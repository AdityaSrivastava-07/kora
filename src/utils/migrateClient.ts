import type { Chat } from '../types';

const MIGRATION_FLAG_KEY = 'kora_migrated_to_sqlite';

function safeJsonParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function runOneTimeMigrationIfNeeded(): Promise<void> {
  try {
    if (localStorage.getItem(MIGRATION_FLAG_KEY) === 'true') {
      return;
    }

    const legacyChats = safeJsonParse<Chat[]>(localStorage.getItem('kora.chats.v1')) || [];
    const legacySettings =
      safeJsonParse<Record<string, unknown>>(localStorage.getItem('kora.settings.v1')) || {};
    const legacyTheme = localStorage.getItem('kora.theme.v1');
    const legacyThinking = localStorage.getItem('kora.thinkingMode.v1');
    const legacyModel = localStorage.getItem('kora.selectedModel.v1');

    if (legacyTheme === 'light' || legacyTheme === 'dark') {
      legacySettings.theme = legacyTheme;
    }
    if (legacyThinking === 'fast' || legacyThinking === 'think') {
      legacySettings.thinkingMode = legacyThinking;
    }
    if (legacyModel) {
      legacySettings.selectedModel = legacyModel;
    }

    if (typeof legacySettings.systemPrompt === 'string') {
      legacySettings.systemPrompt = legacySettings.systemPrompt.replaceAll(
        "on the user's Mac",
        "on the user's device"
      );
    }

    const hasLegacyData =
      legacyChats.length > 0 || Object.keys(legacySettings).length > 0;

    if (hasLegacyData) {
      const res = await fetch('/api/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chats: legacyChats,
          settings: legacySettings,
        }),
      });
      if (!res.ok) {
        return;
      }
    }

    localStorage.setItem(MIGRATION_FLAG_KEY, 'true');
  } catch {
    // Retry on next load if server wasn't ready
  }
}
