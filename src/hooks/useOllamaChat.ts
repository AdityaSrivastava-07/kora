import { useCallback, useRef, useState } from 'react';
import type {
  MemoryCategory,
  OllamaChatMessage,
  ThinkingValue,
  ToolTraceItem,
} from '../types';

interface StreamFinishResult {
  aborted: boolean;
  errored: boolean;
  content: string;
  toolCalls?: ToolTraceItem[];
}

export interface StreamUpdatePayload {
  content: string;
  thinking?: string;
  thinkingDurationSec?: number;
  toolCalls?: ToolTraceItem[];
  toolWarning?: string;
}

interface StreamOptions {
  chatId: string;
  assistantMessageId: string;
  model: string;
  messages: OllamaChatMessage[];
  temperature?: number;
  think?: ThinkingValue;
  useTools?: boolean;
  onUpdate: (payload: StreamUpdatePayload) => void;
  onError: (errorMessage: string) => void;
  onFinish: (result: StreamFinishResult) => void;
}

function sanitizeGeneratedTitle(raw: string): string | null {
  const firstLine = raw.split(/\r?\n/)[0] ?? '';
  const cleaned = firstLine
    .replace(/^[#*\-\s"'`“”‘’]+/, '')
    .replace(/[\s"'`“”‘’.*!?:;,-]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return null;
  if (cleaned.length > 60) {
    return cleaned.slice(0, 60).trim();
  }
  return cleaned;
}

export async function generateChatTitle({
  model,
  userPrompt,
  think,
}: {
  model: string;
  userPrompt: string;
  think?: ThinkingValue;
}): Promise<string | null> {
  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        ...(think !== undefined ? { think } : {}),
        options: { temperature: 0.2 },
        messages: [
          {
            role: 'system',
            content:
              'Generate a concise 3-to-5-word title summarizing the user message. Reply with ONLY the title—no quotes, no markdown, and no trailing punctuation.',
          },
          {
            role: 'user',
            content: userPrompt,
          },
        ],
      }),
    });

    if (!response.ok) return null;
    const data = (await response.json()) as {
      message?: { content?: string };
    };
    if (!data.message?.content) return null;
    return sanitizeGeneratedTitle(data.message.content);
  } catch {
    return null;
  }
}

export async function extractMemoriesFromExchange({
  model,
  userMessage,
  assistantMessage,
  existingMemories,
  think,
}: {
  model: string;
  userMessage: string;
  assistantMessage: string;
  existingMemories: string[];
  think?: ThinkingValue;
}): Promise<{ category: MemoryCategory; content: string }[]> {
  try {
    const trimmedUser = userMessage.trim();
    const trimmedAssistant = assistantMessage.trim();
    if (trimmedUser.length < 12 || trimmedAssistant.length < 8) {
      return [];
    }

    const existingBlock =
      existingMemories.length > 0
        ? `Already saved memories (do NOT repeat these):\n${existingMemories.slice(0, 30).map((m) => `- ${m}`).join('\n')}`
        : 'Already saved memories: none.';

    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        ...(think !== undefined ? { think } : {}),
        options: { temperature: 0.1 },
        messages: [
          {
            role: 'system',
            content: [
              'You extract durable, long-term facts about the user (their projects, tech stack, or persistent preferences).',
              'Return ONLY a JSON array of 0 to 2 objects: [{"category":"project"|"stack"|"preference"|"general","content":"concise third-person or factual statement"}].',
              'Skip transient questions, greetings, math puzzles, one-off debugging snippets, or sensitive credentials/passwords.',
              'If nothing durable is worth saving, return [].',
              existingBlock,
            ].join('\n'),
          },
          {
            role: 'user',
            content: `User said:\n${trimmedUser.slice(0, 1200)}\n\nAssistant replied:\n${trimmedAssistant.slice(0, 1200)}`,
          },
        ],
      }),
    });

    if (!response.ok) return [];
    const data = (await response.json()) as {
      message?: { content?: string };
    };
    const raw = data.message?.content?.trim();
    if (!raw) return [];

    const arrayMatch = /\[[\s\S]*\]/.exec(raw);
    if (!arrayMatch) return [];

    const parsed = JSON.parse(arrayMatch[0]) as Array<{
      category?: string;
      content?: string;
    }>;
    if (!Array.isArray(parsed)) return [];

    const existingLower = new Set(existingMemories.map((m) => m.trim().toLowerCase()));
    const validCategories = new Set(['project', 'stack', 'preference', 'general']);

    const results: { category: MemoryCategory; content: string }[] = [];
    for (const item of parsed.slice(0, 2)) {
      if (!item || typeof item.content !== 'string') continue;
      const content = item.content.trim().replace(/\s+/g, ' ');
      if (content.length < 6 || content.length > 220) continue;
      if (existingLower.has(content.toLowerCase())) continue;

      const cat = String(item.category || 'general').toLowerCase().trim();
      const category = (validCategories.has(cat) ? cat : 'general') as MemoryCategory;
      results.push({ category, content });
      existingLower.add(content.toLowerCase());
    }
    return results;
  } catch {
    return [];
  }
}

export function useOllamaChat() {
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const stopStreaming = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setStreamingMessageId(null);
  }, []);

  const streamChat = useCallback(async (options: StreamOptions) => {
    const {
      assistantMessageId,
      model,
      messages,
      temperature,
      think,
      useTools = false,
      onUpdate,
      onError,
      onFinish,
    } = options;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setStreamingMessageId(assistantMessageId);

    let accumulatedContent = '';
    let accumulatedThinking = '';
    let thinkingStartedAt: number | null = null;
    let thinkingDurationSec: number | undefined;
    let toolCallsList: ToolTraceItem[] = [];
    let toolWarning: string | undefined;
    let aborted = false;
    let errored = false;

    const upsertToolTrace = (incoming: ToolTraceItem) => {
      const idx = toolCallsList.findIndex((item) => item.callId === incoming.callId);
      if (idx === -1) {
        toolCallsList = [...toolCallsList, incoming];
      } else {
        toolCallsList = toolCallsList.map((item, i) =>
          i === idx ? { ...item, ...incoming } : item
        );
      }
    };

    const handleParsedChunk = (parsed: {
      error?: string;
      type?: string;
      callId?: string;
      confirmationId?: string;
      toolName?: string;
      displayName?: string;
      serverName?: string;
      args?: Record<string, unknown>;
      status?: ToolTraceItem['status'];
      durationMs?: number;
      output?: string;
      code?: string;
      message?: string | { content?: string; thinking?: string };
    }) => {
      if (parsed.error) {
        throw new Error(parsed.error);
      }

      let changed = false;

      if (parsed.type === 'tool_confirm_needed' && parsed.callId && parsed.toolName) {
        upsertToolTrace({
          callId: parsed.callId,
          confirmationId: parsed.confirmationId,
          toolName: parsed.toolName,
          displayName: parsed.displayName,
          serverName: parsed.serverName,
          args: parsed.args || {},
          status: 'pending_confirm',
        });
        changed = true;
      } else if (parsed.type === 'tool_start' && parsed.callId && parsed.toolName) {
        upsertToolTrace({
          callId: parsed.callId,
          toolName: parsed.toolName,
          displayName: parsed.displayName,
          serverName: parsed.serverName,
          args: parsed.args || {},
          status: 'running',
        });
        changed = true;
      } else if (parsed.type === 'tool_result' && parsed.callId && parsed.toolName) {
        upsertToolTrace({
          callId: parsed.callId,
          toolName: parsed.toolName,
          displayName: parsed.displayName,
          serverName: parsed.serverName,
          args: parsed.args || {},
          status: parsed.status || 'success',
          durationMs: parsed.durationMs,
          output: parsed.output,
          ...(typeof parsed.error === 'string' ? { error: parsed.error } : {}),
        });
        changed = true;
      } else if (parsed.type === 'tool_warning' && typeof parsed.message === 'string') {
        toolWarning = parsed.message;
        changed = true;
      } else if (parsed.message && typeof parsed.message === 'object') {
        if (parsed.message.thinking) {
          if (thinkingStartedAt === null) {
            thinkingStartedAt = performance.now();
          }
          accumulatedThinking += parsed.message.thinking;
          changed = true;
        }

        if (parsed.message.content) {
          if (thinkingStartedAt !== null && thinkingDurationSec === undefined) {
            thinkingDurationSec = (performance.now() - thinkingStartedAt) / 1000;
          }
          accumulatedContent += parsed.message.content;
          changed = true;
        }
      }

      if (changed) {
        onUpdate({
          content: accumulatedContent,
          ...(accumulatedThinking ? { thinking: accumulatedThinking } : {}),
          ...(thinkingDurationSec !== undefined ? { thinkingDurationSec } : {}),
          ...(toolCallsList.length > 0 ? { toolCalls: toolCallsList } : {}),
          ...(toolWarning ? { toolWarning } : {}),
        });
      }
    };

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
          ...(useTools ? { useTools: true } : {}),
          ...(think !== undefined ? { think } : {}),
          ...(temperature !== undefined ? { options: { temperature } } : {}),
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(
          errPayload.error || `Ollama request failed with status ${response.status}`
        );
      }

      if (!response.body) {
        throw new Error('Streaming response body is unavailable.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;

          const parsed = JSON.parse(line) as {
            error?: string;
            message?: { content?: string; thinking?: string };
            done?: boolean;
          };
          handleParsedChunk(parsed);
        }
      }

      const trailing = buffer.trim();
      if (trailing) {
        try {
          const parsed = JSON.parse(trailing) as {
            error?: string;
            message?: { content?: string; thinking?: string };
          };
          handleParsedChunk(parsed);
        } catch (parseErr) {
          if (parseErr instanceof Error && parseErr.message) {
            throw parseErr;
          }
        }
      }
    } catch (err) {
      if (
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError')
      ) {
        aborted = true;
        return;
      }
      errored = true;
      onError(
        err instanceof Error
          ? err.message
          : 'Failed to communicate with local Ollama server.'
      );
    } finally {
      if (thinkingStartedAt !== null && thinkingDurationSec === undefined && !errored) {
        thinkingDurationSec = (performance.now() - thinkingStartedAt) / 1000;
        onUpdate({
          content: accumulatedContent,
          ...(accumulatedThinking ? { thinking: accumulatedThinking } : {}),
          thinkingDurationSec,
          ...(toolCallsList.length > 0 ? { toolCalls: toolCallsList } : {}),
          ...(toolWarning ? { toolWarning } : {}),
        });
      }
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setStreamingMessageId((current) =>
        current === assistantMessageId ? null : current
      );
      onFinish({
        aborted,
        errored,
        content: accumulatedContent,
        ...(toolCallsList.length > 0 ? { toolCalls: toolCallsList } : {}),
      });
    }
  }, []);

  return {
    streamingMessageId,
    isStreaming: streamingMessageId !== null,
    streamChat,
    stopStreaming,
  };
}
