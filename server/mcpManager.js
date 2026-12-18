import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import {
  StdioClientTransport,
  getDefaultEnvironment,
} from '@modelcontextprotocol/client/stdio';

function sanitizeToolSegment(str) {
  return String(str || '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'tool';
}

function normalizeParametersSchema(inputSchema) {
  if (!inputSchema || typeof inputSchema !== 'object') {
    return { type: 'object', properties: {} };
  }
  const copy = { ...inputSchema };
  if (!copy.type) copy.type = 'object';
  if (!copy.properties || typeof copy.properties !== 'object') {
    copy.properties = {};
  }
  return copy;
}

function extractMcpTextResult(result) {
  const blocks = Array.isArray(result?.content) ? result.content : [];
  const textParts = [];

  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'text' && typeof block.text === 'string') {
      textParts.push(block.text);
    } else if (block.type === 'resource' && block.resource?.text) {
      textParts.push(String(block.resource.text));
    } else if (block.type === 'image') {
      textParts.push(`[Image content: ${block.mimeType || 'image'}]`);
    } else {
      textParts.push(JSON.stringify(block));
    }
  }

  let output = textParts.join('\n').trim();
  if (!output && result?.structuredContent !== undefined) {
    output = JSON.stringify(result.structuredContent);
  }
  if (!output) {
    output = '(MCP tool completed with no output)';
  }

  if (result?.isError) {
    return JSON.stringify({ error: output });
  }
  return output;
}

export class McpManager {
  constructor(dbHandle) {
    this.dbHandle = dbHandle;
    // serverId -> { config, client, transport, status, error, tools, stderrTail }
    this.connections = new Map();
    // namespacedToolName -> { serverId, originalName, definition }
    this.toolIndex = new Map();
  }

  rebuildToolIndex() {
    this.toolIndex.clear();
    for (const [serverId, entry] of this.connections.entries()) {
      if (!entry.config.enabled || entry.status !== 'connected') continue;
      for (const tool of entry.tools) {
        const namespaced = `mcp__${sanitizeToolSegment(serverId)}__${sanitizeToolSegment(tool.name)}`;
        // Ensure uniqueness if sanitization ever causes a collision
        let finalName = namespaced;
        let suffix = 1;
        while (this.toolIndex.has(finalName)) {
          suffix += 1;
          finalName = `${namespaced}_${suffix}`;
        }

        const definition = {
          type: 'function',
          function: {
            name: finalName,
            description: `[MCP: ${entry.config.name}] ${tool.description || tool.name}`,
            parameters: normalizeParametersSchema(tool.inputSchema),
          },
        };

        this.toolIndex.set(finalName, {
          serverId,
          serverName: entry.config.name,
          originalName: tool.name,
          namespacedName: finalName,
          definition,
        });
      }
    }
  }

  async connectServer(config) {
    await this.disconnectServer(config.id);

    if (!config.enabled) {
      this.connections.set(config.id, {
        config,
        client: null,
        transport: null,
        status: 'disconnected',
        error: null,
        tools: [],
      });
      this.rebuildToolIndex();
      return this.getServerView(config);
    }

    const entry = {
      config,
      client: null,
      transport: null,
      status: 'connecting',
      error: null,
      tools: [],
    };
    this.connections.set(config.id, entry);

    let transport;
    try {
      if (config.transport === 'http') {
        const targetUrl = new URL(config.url);
        transport = new StreamableHTTPClientTransport(targetUrl);
      } else {
        const defaultEnv = getDefaultEnvironment();
        const extraEnv = {};
        if (config.env && typeof config.env === 'object') {
          for (const [k, v] of Object.entries(config.env)) {
            if (typeof k === 'string' && v !== undefined && v !== null) {
              extraEnv[k] = String(v);
            }
          }
        }
        const mergedEnv = {
          ...defaultEnv,
          ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
          ...extraEnv,
        };
        transport = new StdioClientTransport({
          command: config.command,
          args: Array.isArray(config.args) ? config.args.map(String) : [],
          env: mergedEnv,
          stderr: 'pipe',
        });
        if (transport.stderr) {
          transport.stderr.on('data', (chunk) => {
            const msg = String(chunk).trim();
            if (msg) {
              entry.stderrTail = msg.slice(-400);
            }
          });
        }
      }

      const client = new Client({
        name: 'Kora',
        version: '1.0.0',
      });

      transport.onclose = () => {
        if (this.connections.get(config.id) === entry && entry.status === 'connected') {
          entry.status = 'error';
          entry.error = entry.stderrTail || 'MCP transport closed unexpectedly.';
          this.rebuildToolIndex();
        }
      };

      transport.onerror = (err) => {
        if (this.connections.get(config.id) === entry) {
          entry.error = err instanceof Error ? err.message : String(err);
        }
      };

      entry.client = client;
      entry.transport = transport;

      await client.connect(transport);
      const listRes = await client.listTools();
      entry.tools = Array.isArray(listRes?.tools) ? listRes.tools : [];
      entry.status = 'connected';
      entry.error = null;
      this.rebuildToolIndex();
    } catch (err) {
      entry.status = 'error';
      entry.error = err instanceof Error ? err.message : String(err);
      entry.tools = [];
      try {
        if (entry.client) {
          await entry.client.close();
        } else if (transport) {
          await transport.close();
        }
      } catch {
        // Ignore cleanup failures
      }
      entry.client = null;
      entry.transport = null;
      this.rebuildToolIndex();
    }

    return this.getServerView(config);
  }

  async disconnectServer(serverId) {
    const existing = this.connections.get(serverId);
    if (!existing) return;

    this.connections.delete(serverId);
    this.rebuildToolIndex();

    try {
      if (existing.client) {
        await existing.client.close();
      } else if (existing.transport) {
        await existing.transport.close();
      }
    } catch {
      // Ignore shutdown errors
    }
  }

  async syncFromDb() {
    const servers = this.dbHandle.listMcpServers();
    const activeIds = new Set(servers.map((s) => s.id));

    for (const existingId of Array.from(this.connections.keys())) {
      if (!activeIds.has(existingId)) {
        await this.disconnectServer(existingId);
      }
    }

    await Promise.all(
      servers.map((srv) => this.connectServer(srv))
    );
  }

  getServerView(config) {
    const entry = this.connections.get(config.id);
    const status = !config.enabled
      ? 'disconnected'
      : entry?.status || 'disconnected';
    const tools = (entry?.tools || []).map((t) => {
      const match = Array.from(this.toolIndex.values()).find(
        (idx) => idx.serverId === config.id && idx.originalName === t.name
      );
      return {
        name: t.name,
        namespacedName: match?.namespacedName || `mcp__${sanitizeToolSegment(config.id)}__${sanitizeToolSegment(t.name)}`,
        description: t.description || '',
      };
    });

    return {
      ...config,
      status,
      error: entry?.error || null,
      tools,
      toolCount: tools.length,
    };
  }

  listServerViews() {
    const servers = this.dbHandle.listMcpServers();
    return servers.map((srv) => this.getServerView(srv));
  }

  getActiveToolDefinitions() {
    return Array.from(this.toolIndex.values()).map((item) => item.definition);
  }

  getToolMeta(namespacedName) {
    const indexed = this.toolIndex.get(namespacedName);
    if (!indexed) return null;
    const srv = this.dbHandle.getMcpServer(indexed.serverId);
    const askBeforeRunning = Boolean(
      srv?.askBeforeRunning ||
        (Array.isArray(srv?.askTools) && srv.askTools.includes(indexed.originalName))
    );
    return {
      ...indexed,
      askBeforeRunning,
    };
  }

  requiresConfirmation(namespacedName) {
    const meta = this.getToolMeta(namespacedName);
    return Boolean(meta?.askBeforeRunning);
  }

  async callNamespacedTool(namespacedName, args = {}) {
    const indexed = this.toolIndex.get(namespacedName);
    if (!indexed) {
      throw new Error(`MCP tool "${namespacedName}" is not connected.`);
    }
    const entry = this.connections.get(indexed.serverId);
    if (!entry || !entry.client || entry.status !== 'connected') {
      throw new Error(`MCP server "${indexed.serverName}" is not connected.`);
    }

    const result = await entry.client.callTool({
      name: indexed.originalName,
      arguments: args && typeof args === 'object' ? args : {},
    });

    return extractMcpTextResult(result);
  }

  async closeAll() {
    const ids = Array.from(this.connections.keys());
    await Promise.all(ids.map((id) => this.disconnectServer(id)));
  }
}
