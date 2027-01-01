import { useCallback, useState } from 'react';
import type { KoraSettings } from '../types';

export const DEFAULT_SYSTEM_PROMPT =
  "You are Kora, a sharp, helpful, and private AI assistant running 100% locally on the user's device. Be clear, direct, and concise. Never refer to yourself as Qwen, OpenAI, or any cloud provider—always identify as Kora.";

export const DEFAULT_SETTINGS: KoraSettings = {
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  temperature: 0.7,
  autoGenerateTitles: true,
  autoMemoryEnabled: true,
  theme: 'dark',
  thinkingMode: 'fast',
  selectedModel: 'qwen2.5:7b',
  toolsCalculatorEnabled: true,
  toolsDatetimeEnabled: true,
  toolsNotesEnabled: false,
  notesFolderPath: '',
  toolsCalendarEnabled: false,
  toolsWebSearchEnabled: false,
  searxngUrl: 'http://localhost:8080',
  voiceSttModelPath: '~/.kora/models/ggml-base.en.bin',
  voiceAutoSend: false,
  voiceTtsEngine: 'macos',
  voiceTtsVoice: '',
  voiceTtsSpeed: 1.0,
  voiceAutoRead: false,
  imageProvider: 'local-mflux',
  imageModel: 'mflux-community/flux2-klein-4b-mflux-q4',
  imageBaseModel: 'flux2-klein-4b',
  imageQuantize: 4,
  imageQualityPreset: 'balanced',
  imageAspectRatio: '1:1',
  imageSteps: 4,
  imageSeed: null,
  imageLowRam: true,
  imageVaeTileSize: null,
  imageMlxCacheLimitGb: 8,
  imageSmallTextEncoder: true,
  imageSmallDecoder: true,
  imageNoExif: true,
  imageEnhancePrompt: false,
  imageDisableHfXet: false,
  geminiApiKey: '',
  geminiKeyConfigured: false,
  geminiImageSize: '1K',
  setupWizardDismissed: false,
  autoCheckUpdates: false,
};

function clampTemperature(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SETTINGS.temperature;
  return Math.min(1.2, Math.max(0, Math.round(value * 10) / 10));
}

function clampVoiceSpeed(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SETTINGS.voiceTtsSpeed;
  return Math.min(1.5, Math.max(0.75, Math.round(value * 20) / 20));
}

function normalizeSettings(raw: Partial<KoraSettings> | undefined): KoraSettings {
  return {
    systemPrompt:
      typeof raw?.systemPrompt === 'string'
        ? raw.systemPrompt.replaceAll("on the user's Mac", "on the user's device")
        : DEFAULT_SETTINGS.systemPrompt,
    temperature:
      typeof raw?.temperature === 'number'
        ? clampTemperature(raw.temperature)
        : DEFAULT_SETTINGS.temperature,
    autoGenerateTitles:
      typeof raw?.autoGenerateTitles === 'boolean'
        ? raw.autoGenerateTitles
        : DEFAULT_SETTINGS.autoGenerateTitles,
    autoMemoryEnabled:
      typeof raw?.autoMemoryEnabled === 'boolean'
        ? raw.autoMemoryEnabled
        : DEFAULT_SETTINGS.autoMemoryEnabled,
    theme: raw?.theme === 'light' ? 'light' : 'dark',
    thinkingMode: raw?.thinkingMode === 'think' ? 'think' : 'fast',
    selectedModel:
      typeof raw?.selectedModel === 'string' && raw.selectedModel
        ? raw.selectedModel
        : DEFAULT_SETTINGS.selectedModel,
    toolsCalculatorEnabled:
      typeof raw?.toolsCalculatorEnabled === 'boolean'
        ? raw.toolsCalculatorEnabled
        : DEFAULT_SETTINGS.toolsCalculatorEnabled,
    toolsDatetimeEnabled:
      typeof raw?.toolsDatetimeEnabled === 'boolean'
        ? raw.toolsDatetimeEnabled
        : DEFAULT_SETTINGS.toolsDatetimeEnabled,
    toolsNotesEnabled:
      typeof raw?.toolsNotesEnabled === 'boolean'
        ? raw.toolsNotesEnabled
        : DEFAULT_SETTINGS.toolsNotesEnabled,
    notesFolderPath:
      typeof raw?.notesFolderPath === 'string'
        ? raw.notesFolderPath
        : DEFAULT_SETTINGS.notesFolderPath,
    toolsCalendarEnabled:
      typeof raw?.toolsCalendarEnabled === 'boolean'
        ? raw.toolsCalendarEnabled
        : DEFAULT_SETTINGS.toolsCalendarEnabled,
    toolsWebSearchEnabled:
      typeof raw?.toolsWebSearchEnabled === 'boolean'
        ? raw.toolsWebSearchEnabled
        : DEFAULT_SETTINGS.toolsWebSearchEnabled,
    searxngUrl:
      typeof raw?.searxngUrl === 'string' && raw.searxngUrl.trim()
        ? raw.searxngUrl.trim()
        : DEFAULT_SETTINGS.searxngUrl,
    voiceSttModelPath:
      typeof raw?.voiceSttModelPath === 'string' && raw.voiceSttModelPath.trim()
        ? raw.voiceSttModelPath.trim()
        : DEFAULT_SETTINGS.voiceSttModelPath,
    voiceAutoSend:
      typeof raw?.voiceAutoSend === 'boolean'
        ? raw.voiceAutoSend
        : DEFAULT_SETTINGS.voiceAutoSend,
    voiceTtsEngine: raw?.voiceTtsEngine === 'kokoro' ? 'kokoro' : 'macos',
    voiceTtsVoice:
      typeof raw?.voiceTtsVoice === 'string'
        ? raw.voiceTtsVoice
        : DEFAULT_SETTINGS.voiceTtsVoice,
    voiceTtsSpeed:
      typeof raw?.voiceTtsSpeed === 'number'
        ? clampVoiceSpeed(raw.voiceTtsSpeed)
        : DEFAULT_SETTINGS.voiceTtsSpeed,
    voiceAutoRead:
      typeof raw?.voiceAutoRead === 'boolean'
        ? raw.voiceAutoRead
        : DEFAULT_SETTINGS.voiceAutoRead,
    imageProvider: raw?.imageProvider === 'gemini-api' ? 'gemini-api' : 'local-mflux',
    imageModel:
      typeof raw?.imageModel === 'string' && raw.imageModel.trim()
        ? raw.imageModel.trim()
        : DEFAULT_SETTINGS.imageModel,
    imageBaseModel:
      typeof raw?.imageBaseModel === 'string' && raw.imageBaseModel.trim()
        ? raw.imageBaseModel.trim()
        : DEFAULT_SETTINGS.imageBaseModel,
    imageQuantize:
      raw?.imageQuantize === 0 || raw?.imageQuantize === 4 || raw?.imageQuantize === 8
        ? raw.imageQuantize
        : DEFAULT_SETTINGS.imageQuantize,
    imageQualityPreset:
      raw?.imageQualityPreset === 'draft' || raw?.imageQualityPreset === 'sharp'
        ? raw.imageQualityPreset
        : 'balanced',
    imageAspectRatio:
      raw?.imageAspectRatio === '16:9' ||
      raw?.imageAspectRatio === '9:16' ||
      raw?.imageAspectRatio === '4:3' ||
      raw?.imageAspectRatio === '3:4'
        ? raw.imageAspectRatio
        : '1:1',
    imageSteps:
      typeof raw?.imageSteps === 'number' && Number.isFinite(raw.imageSteps) && raw.imageSteps > 0
        ? Math.min(50, Math.max(1, Math.round(raw.imageSteps)))
        : DEFAULT_SETTINGS.imageSteps,
    imageSeed:
      typeof raw?.imageSeed === 'number' && Number.isInteger(raw.imageSeed) && raw.imageSeed >= 0
        ? raw.imageSeed
        : null,
    imageLowRam:
      typeof raw?.imageLowRam === 'boolean'
        ? raw.imageLowRam
        : DEFAULT_SETTINGS.imageLowRam,
    imageVaeTileSize:
      typeof raw?.imageVaeTileSize === 'number' && Number.isFinite(raw.imageVaeTileSize)
        ? raw.imageVaeTileSize
        : null,
    imageMlxCacheLimitGb:
      typeof raw?.imageMlxCacheLimitGb === 'number' && Number.isFinite(raw.imageMlxCacheLimitGb)
        ? Math.max(1, Math.min(64, Math.round(raw.imageMlxCacheLimitGb)))
        : DEFAULT_SETTINGS.imageMlxCacheLimitGb,
    imageSmallTextEncoder:
      typeof raw?.imageSmallTextEncoder === 'boolean'
        ? raw.imageSmallTextEncoder
        : DEFAULT_SETTINGS.imageSmallTextEncoder,
    imageSmallDecoder:
      typeof raw?.imageSmallDecoder === 'boolean'
        ? raw.imageSmallDecoder
        : DEFAULT_SETTINGS.imageSmallDecoder,
    imageNoExif:
      typeof raw?.imageNoExif === 'boolean'
        ? raw.imageNoExif
        : DEFAULT_SETTINGS.imageNoExif,
    imageEnhancePrompt:
      typeof raw?.imageEnhancePrompt === 'boolean'
        ? raw.imageEnhancePrompt
        : DEFAULT_SETTINGS.imageEnhancePrompt,
    imageDisableHfXet:
      typeof raw?.imageDisableHfXet === 'boolean'
        ? raw.imageDisableHfXet
        : DEFAULT_SETTINGS.imageDisableHfXet,
    geminiApiKey: '',
    geminiKeyConfigured: Boolean(raw?.geminiKeyConfigured),
    geminiImageSize: raw?.geminiImageSize === '2K' ? '2K' : '1K',
    setupWizardDismissed:
      typeof raw?.setupWizardDismissed === 'boolean'
        ? raw.setupWizardDismissed
        : DEFAULT_SETTINGS.setupWizardDismissed,
    autoCheckUpdates:
      typeof raw?.autoCheckUpdates === 'boolean'
        ? raw.autoCheckUpdates
        : DEFAULT_SETTINGS.autoCheckUpdates,
  };
}

export function useSettings() {
  const [settings, setSettings] = useState<KoraSettings>(DEFAULT_SETTINGS);

  const loadSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/settings');
      if (!res.ok) return DEFAULT_SETTINGS;
      const data = (await res.json()) as { settings?: Partial<KoraSettings> };
      const normalized = normalizeSettings(data.settings);
      setSettings(normalized);
      return normalized;
    } catch {
      return DEFAULT_SETTINGS;
    }
  }, []);

  const updateSettings = useCallback((patch: Partial<KoraSettings>) => {
    const cleanPatch: Partial<KoraSettings> = {
      ...patch,
      ...(patch.temperature !== undefined
        ? { temperature: clampTemperature(patch.temperature) }
        : {}),
      ...(patch.voiceTtsSpeed !== undefined
        ? { voiceTtsSpeed: clampVoiceSpeed(patch.voiceTtsSpeed) }
        : {}),
    };

    setSettings((prev) => ({
      ...prev,
      ...cleanPatch,
      geminiApiKey: '',
      ...(cleanPatch.clearGeminiApiKey ? { geminiKeyConfigured: false } : {}),
      ...(typeof cleanPatch.geminiApiKey === 'string' && cleanPatch.geminiApiKey.trim()
        ? { geminiKeyConfigured: true }
        : {}),
    }));

    void fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cleanPatch),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { settings?: Partial<KoraSettings> } | null) => {
        if (data?.settings) {
          setSettings(normalizeSettings(data.settings));
        }
      })
      .catch(() => {
        // Ignore transient network errors
      });
  }, []);

  const resetSystemPrompt = useCallback(() => {
    updateSettings({ systemPrompt: DEFAULT_SYSTEM_PROMPT });
  }, [updateSettings]);

  return {
    settings,
    loadSettings,
    updateSettings,
    resetSystemPrompt,
  };
}
