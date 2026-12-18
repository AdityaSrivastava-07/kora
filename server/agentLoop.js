import crypto from 'node:crypto';
import {
  buildAllActiveTools,
  executeToolCall,
} from './tools/index.js';

const MAX_TOOL_ROUNDS = 5;

function writeNdjson(res, obj) {
  if (!res.writableEnded) {
    res.write(`${JSON.stringify(obj)}\n`);
  }
}

function normalizeToolArguments(rawArgs) {
  if (!rawArgs) return {};
  if (typeof rawArgs === 'string') {
    try {
      const parsed = JSON.parse(rawArgs);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return { raw: rawArgs };
    }
  }
  if (typeof rawArgs === 'object') {
    return rawArgs;
  }
  return {};
}

function looksLikeMalformedToolSyntax(content) {
  if (!content || typeof content !== 'string') return false;
  if (content.includes('<tool_call>') || content.includes('<function=')) {
    return true;
  }
  return /(?:^|\n)\s*(?:```json\s*)?\{\s*"(?:name|function|tool)"\s*:\s*"[a-zA-Z0-9_:-]+"\s*,\s*"(?:arguments|parameters|args)"\s*:/m.test(
    content
  );
}

function tryExtractToolError(outputStr) {
  if (typeof outputStr !== 'string') return null;
  const trimmed = outputStr.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
  } catch {
    return null;
  }
  return null;
}

export function createPendingConfirmationsStore() {
  // confirmationId -> { resolve, cleanup }
  const pending = new Map();

  function waitForConfirmation(confirmationId, signal) {
    return new Promise((resolve) => {
      const finish = (approved) => {
        if (!pending.has(confirmationId)) return;
        pending.delete(confirmationId);
        signal?.removeEventListener('abort', onAbort);
        resolve(Boolean(approved));
      };

      const onAbort = () => finish(false);
      if (signal?.aborted) {
        resolve(false);
        return;
      }
      signal?.addEventListener('abort', onAbort, { once: true });

      pending.set(confirmationId, { resolve: finish });
    });
  }

  function resolveConfirmation(confirmationId, approved) {
    const entry = pending.get(confirmationId);
    if (!entry) return false;
    entry.resolve(Boolean(approved));
    return true;
  }

  return { waitForConfirmation, resolveConfirmation };
}

export async function runAgentChatStream({
  res,
  body,
  ollamaHost,
  dbHandle,
  mcpManager,
  pendingConfirmations,
  signal,
}) {
  const settings = dbHandle.getSettings();
  const activeTools = buildAllActiveTools({ settings, mcpManager });

  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no',
  });
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const loopMessages = Array.isArray(body.messages) ? [...body.messages] : [];
  let anyToolExecuted = false;

  try {
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
      if (signal.aborted || res.writableEnded) break;

      const ollamaPayload = {
        model: body.model,
        messages: loopMessages,
        stream: true,
        ...(activeTools.length > 0 ? { tools: activeTools } : {}),
        ...(body.think !== undefined ? { think: body.think } : {}),
        ...(body.options ? { options: body.options } : {}),
      };

      const ollamaRes = await fetch(`${ollamaHost}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ollamaPayload),
        signal,
      });

      if (!ollamaRes.ok) {
        const errText = await ollamaRes.text().catch(() => '');
        let errMessage = `Ollama returned HTTP ${ollamaRes.status}`;
        try {
          const parsedErr = JSON.parse(errText);
          if (parsedErr?.error) errMessage = parsedErr.error;
        } catch {
          if (errText) errMessage = errText;
        }
        writeNdjson(res, { error: errMessage });
        break;
      }

      if (!ollamaRes.body) {
        writeNdjson(res, { error: 'Ollama response body is unavailable.' });
        break;
      }

      const reader = ollamaRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let roundContent = '';
      let roundThinking = '';
      const roundToolCalls = [];

      const processLine = (rawLine) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return;
        const parsed = JSON.parse(trimmed);
        if (parsed.error) {
          throw new Error(parsed.error);
        }

        const msg = parsed.message || {};
        if (typeof msg.thinking === 'string' && msg.thinking.length > 0) {
          roundThinking += msg.thinking;
          writeNdjson(res, {
            message: { thinking: msg.thinking },
            done: false,
          });
        }
        if (typeof msg.content === 'string' && msg.content.length > 0) {
          roundContent += msg.content;
          writeNdjson(res, {
            message: { content: msg.content },
            done: false,
          });
        }
        if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
          for (const tc of msg.tool_calls) {
            if (tc && tc.function) {
              roundToolCalls.push(tc);
            }
          }
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          processLine(line);
        }
      }

      if (buffer.trim()) {
        processLine(buffer);
      }

      if (roundToolCalls.length === 0) {
        if (
          !anyToolExecuted &&
          activeTools.length > 0 &&
          looksLikeMalformedToolSyntax(roundContent)
        ) {
          console.warn(
            `[kora-tools] Model "${body.model}" emitted raw tool JSON in content (think=${String(
              body.think
            )}).`
          );
          writeNdjson(res, {
            type: 'tool_warning',
            code: 'MALFORMED_TOOL_CALL',
            message:
              body.think === false
                ? 'Model emitted raw tool JSON instead of a structured tool call. Try switching to Think mode and regenerating.'
                : 'Model emitted raw tool JSON instead of invoking the tool.',
          });
        }
        writeNdjson(res, { done: true });
        break;
      }

      if (round >= MAX_TOOL_ROUNDS) {
        writeNdjson(res, {
          message: {
            content: '\n\n_Reached the maximum of 5 tool call rounds._',
          },
          done: true,
        });
        break;
      }

      anyToolExecuted = true;
      loopMessages.push({
        role: 'assistant',
        content: roundContent || '',
        ...(roundThinking ? { thinking: roundThinking } : {}),
        tool_calls: roundToolCalls,
      });

      for (const call of roundToolCalls) {
        if (signal.aborted || res.writableEnded) break;

        const callId = call.id || crypto.randomUUID();
        const toolName = String(call.function?.name || '');
        const args = normalizeToolArguments(call.function?.arguments);
        const mcpMeta = toolName.startsWith('mcp__')
          ? mcpManager.getToolMeta(toolName)
          : null;
        const displayName = mcpMeta ? mcpMeta.originalName : toolName;
        const serverName = mcpMeta ? mcpMeta.serverName : undefined;

        if (mcpMeta?.askBeforeRunning) {
          const confirmationId = crypto.randomUUID();
          writeNdjson(res, {
            type: 'tool_confirm_needed',
            callId,
            confirmationId,
            toolName,
            displayName,
            serverName,
            args,
          });

          const approved = await pendingConfirmations.waitForConfirmation(
            confirmationId,
            signal
          );

          if (signal.aborted || res.writableEnded) break;

          if (!approved) {
            const deniedMsg = 'User declined to run this tool.';
            writeNdjson(res, {
              type: 'tool_result',
              callId,
              toolName,
              displayName,
              serverName,
              args,
              status: 'denied',
              durationMs: 0,
              output: deniedMsg,
            });
            loopMessages.push({
              role: 'tool',
              tool_name: toolName,
              content: JSON.stringify({ error: deniedMsg }),
            });
            continue;
          }
        }

        writeNdjson(res, {
          type: 'tool_start',
          callId,
          toolName,
          displayName,
          serverName,
          args,
        });

        const startedAt = Date.now();
        try {
          const output = await executeToolCall({
            toolName,
            args,
            settings,
            mcpManager,
          });
          const durationMs = Date.now() - startedAt;
          const toolErr = tryExtractToolError(output);

          writeNdjson(res, {
            type: 'tool_result',
            callId,
            toolName,
            displayName,
            serverName,
            args,
            status: toolErr ? 'error' : 'success',
            durationMs,
            output,
            ...(toolErr ? { error: toolErr } : {}),
          });

          loopMessages.push({
            role: 'tool',
            tool_name: toolName,
            content: output,
          });
        } catch (err) {
          const durationMs = Date.now() - startedAt;
          const errMessage = err instanceof Error ? err.message : String(err);
          const serializedError = JSON.stringify({ error: errMessage });

          writeNdjson(res, {
            type: 'tool_result',
            callId,
            toolName,
            displayName,
            serverName,
            args,
            status: 'error',
            durationMs,
            output: serializedError,
            error: errMessage,
          });

          loopMessages.push({
            role: 'tool',
            tool_name: toolName,
            content: serializedError,
          });
        }
      }
    }
  } catch (err) {
    if (!signal.aborted && !res.writableEnded) {
      writeNdjson(res, {
        error: err instanceof Error ? err.message : 'Agent loop failed.',
      });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
}
