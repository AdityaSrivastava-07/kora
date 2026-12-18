import { useCallback, useState } from 'react';
import type { MemoryCategory, MemoryItem } from '../types';

export function useMemories() {
  const [memories, setMemories] = useState<MemoryItem[]>([]);

  const loadMemories = useCallback(async () => {
    try {
      const res = await fetch('/api/memories');
      if (!res.ok) return;
      const data = (await res.json()) as { memories?: MemoryItem[] };
      if (Array.isArray(data.memories)) {
        setMemories(data.memories);
      }
    } catch {
      // Ignore transient errors
    }
  }, []);

  const addMemory = useCallback(
    async ({
      content,
      category = 'general',
      sourceChatId = null,
    }: {
      content: string;
      category?: MemoryCategory;
      sourceChatId?: string | null;
    }): Promise<(MemoryItem & { duplicate?: boolean }) | null> => {
      const res = await fetch('/api/memories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, category, sourceChatId, enabled: true }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        memory?: MemoryItem & { duplicate?: boolean };
      };
      if (data.memory && !data.memory.duplicate) {
        setMemories((prev) => [data.memory!, ...prev]);
      }
      return data.memory ?? null;
    },
    []
  );

  const updateMemory = useCallback(
    async (
      id: string,
      patch: Partial<Pick<MemoryItem, 'content' | 'category' | 'enabled'>>
    ) => {
      setMemories((prev) =>
        prev.map((m) => (m.id === id ? { ...m, ...patch, updatedAt: Date.now() } : m))
      );
      const res = await fetch(`/api/memories/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = (await res.json()) as { memory?: MemoryItem };
        if (data.memory) {
          setMemories((prev) =>
            prev.map((m) => (m.id === id ? data.memory! : m))
          );
        }
      }
    },
    []
  );

  const removeMemory = useCallback(async (id: string) => {
    setMemories((prev) => prev.filter((m) => m.id !== id));
    await fetch(`/api/memories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }).catch(() => {});
  }, []);

  const buildMemoriesBlock = useCallback((): string => {
    const enabled = memories.filter((m) => m.enabled).slice(0, 20);
    if (enabled.length === 0) return '';

    const lines: string[] = [];
    let totalChars = 0;
    for (const m of enabled) {
      const line = `- [${m.category}] ${m.content}`;
      if (totalChars + line.length + 1 > 1500 && lines.length > 0) break;
      lines.push(line);
      totalChars += line.length + 1;
    }

    if (lines.length === 0) return '';
    return [
      'Known context about the user (use naturally when relevant, do not repeat back unprompted):',
      ...lines,
    ].join('\n');
  }, [memories]);

  return {
    memories,
    loadMemories,
    addMemory,
    updateMemory,
    removeMemory,
    buildMemoriesBlock,
  };
}
