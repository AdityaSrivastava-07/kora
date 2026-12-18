import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TrainingExample } from '../types';

export function useTrainingData() {
  const [savedExamples, setSavedExamples] = useState<TrainingExample[]>([]);
  const [loading, setLoading] = useState(false);

  const refreshTrainingData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/training/list');
      if (!res.ok) return;
      const data = (await res.json()) as { items?: TrainingExample[] };
      if (Array.isArray(data.items)) {
        setSavedExamples(data.items);
      }
    } catch {
      // Ignore network errors silently on background load
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshTrainingData();
  }, [refreshTrainingData]);

  const savedMessageIds = useMemo(
    () => new Set(savedExamples.map((item) => item.messageId)),
    [savedExamples]
  );

  const saveExample = useCallback(
    async ({
      messageId,
      model,
      messages,
    }: {
      messageId: string;
      model: string;
      messages: { role: 'system' | 'user' | 'assistant'; content: string }[];
    }) => {
      const res = await fetch('/api/training/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId, model, messages }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        entry?: TrainingExample;
        alreadyExists?: boolean;
        error?: string;
      };

      if (!res.ok) {
        throw new Error(payload.error || 'Failed to save training example.');
      }

      if (payload.entry && !payload.alreadyExists) {
        setSavedExamples((prev) => {
          if (prev.some((e) => e.messageId === payload.entry!.messageId)) {
            return prev;
          }
          return [...prev, payload.entry!];
        });
      }
    },
    []
  );

  const removeExample = useCallback(async (messageId: string) => {
    const res = await fetch(
      `/api/training/remove/${encodeURIComponent(messageId)}`,
      { method: 'DELETE' }
    );
    if (!res.ok) {
      throw new Error('Failed to remove training example.');
    }
    setSavedExamples((prev) => prev.filter((item) => item.messageId !== messageId));
  }, []);

  return {
    savedExamples,
    savedMessageIds,
    loading,
    refreshTrainingData,
    saveExample,
    removeExample,
  };
}
