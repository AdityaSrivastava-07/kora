import { useCallback, useState } from 'react';
import type { McpServerView, McpTransportType } from '../types';

export interface McpServerInput {
  name: string;
  transport: McpTransportType;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  enabled?: boolean;
  askBeforeRunning?: boolean;
  askTools?: string[];
}

export function useMcpServers() {
  const [servers, setServers] = useState<McpServerView[]>([]);
  const [loading, setLoading] = useState(false);

  const loadServers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/mcp/servers');
      if (!res.ok) return [];
      const data = (await res.json()) as { servers?: McpServerView[] };
      const list = Array.isArray(data.servers) ? data.servers : [];
      setServers(list);
      return list;
    } catch {
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  const createServer = useCallback(async (input: McpServerInput) => {
    const res = await fetch('/api/mcp/servers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as {
      server?: McpServerView;
      error?: string;
    };
    if (!res.ok || !data.server) {
      throw new Error(data.error || 'Failed to add MCP server.');
    }
    setServers((prev) => [...prev, data.server!]);
    return data.server;
  }, []);

  const updateServer = useCallback(
    async (id: string, patch: Partial<McpServerInput>) => {
      const res = await fetch(`/api/mcp/servers/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = (await res.json().catch(() => ({}))) as {
        server?: McpServerView;
        error?: string;
      };
      if (!res.ok || !data.server) {
        throw new Error(data.error || 'Failed to update MCP server.');
      }
      setServers((prev) =>
        prev.map((s) => (s.id === id ? data.server! : s))
      );
      return data.server;
    },
    []
  );

  const deleteServer = useCallback(async (id: string) => {
    const res = await fetch(`/api/mcp/servers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || 'Failed to delete MCP server.');
    }
    setServers((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const reconnectServer = useCallback(async (id: string) => {
    const res = await fetch(
      `/api/mcp/servers/${encodeURIComponent(id)}/reconnect`,
      { method: 'POST' }
    );
    const data = (await res.json().catch(() => ({}))) as {
      server?: McpServerView;
      error?: string;
    };
    if (!res.ok || !data.server) {
      throw new Error(data.error || 'Failed to reconnect MCP server.');
    }
    setServers((prev) =>
      prev.map((s) => (s.id === id ? data.server! : s))
    );
    return data.server;
  }, []);

  return {
    servers,
    loading,
    loadServers,
    createServer,
    updateServer,
    deleteServer,
    reconnectServer,
  };
}
