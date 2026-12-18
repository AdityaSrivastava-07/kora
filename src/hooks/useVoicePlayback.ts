import { useCallback, useEffect, useRef, useState } from 'react';
import type { TtsEngine } from '../types';

export function useVoicePlayback() {
  const [loadingMessageId, setLoadingMessageId] = useState<string | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const stopSpeaking = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (audioRef.current) {
      try {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.pause();
        audioRef.current.removeAttribute('src');
        audioRef.current.load();
      } catch {
        // Ignore audio cleanup errors
      }
      audioRef.current = null;
    }
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setLoadingMessageId(null);
    setSpeakingMessageId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, [stopSpeaking]);

  const speakMessage = useCallback(
    async ({
      messageId,
      text,
      engine,
      voice,
      speed,
      onFallback,
      onError,
    }: {
      messageId: string;
      text: string;
      engine: TtsEngine;
      voice: string;
      speed: number;
      onFallback?: (fallbackEngine: string) => void;
      onError?: (errorMessage: string) => void;
    }) => {
      // Toggle off if already speaking/loading this exact message
      if (speakingMessageId === messageId || loadingMessageId === messageId) {
        stopSpeaking();
        return;
      }

      stopSpeaking();

      const controller = new AbortController();
      abortRef.current = controller;
      setLoadingMessageId(messageId);

      try {
        const res = await fetch('/api/voice/speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, engine, voice, speed }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errBody.error || `Speech synthesis failed (HTTP ${res.status})`);
        }

        const fallbackHeader = res.headers.get('X-Kora-TTS-Fallback');
        if (fallbackHeader) {
          onFallback?.(fallbackHeader);
        }

        const wavBlob = await res.blob();
        if (controller.signal.aborted) return;

        const objectUrl = URL.createObjectURL(wavBlob);
        objectUrlRef.current = objectUrl;

        const audio = new Audio(objectUrl);
        audioRef.current = audio;

        audio.onended = () => {
          stopSpeaking();
        };
        audio.onerror = () => {
          stopSpeaking();
          onError?.('Unable to play synthesized audio.');
        };

        setLoadingMessageId(null);
        setSpeakingMessageId(messageId);
        await audio.play();
      } catch (err) {
        if (
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return;
        }
        stopSpeaking();
        onError?.(
          err instanceof Error ? err.message : 'Unable to generate speech.'
        );
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [loadingMessageId, speakingMessageId, stopSpeaking]
  );

  return {
    loadingMessageId,
    speakingMessageId,
    speakMessage,
    stopSpeaking,
  };
}
