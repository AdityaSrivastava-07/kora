import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  OllamaModel,
  ThinkingMetadata,
  ThinkingMode,
  ThinkingValue,
} from '../types';

const DEFAULT_MODEL = 'qwen2.5:7b';
const VISION_FAMILY_PATTERNS = [
  'gemma4',
  'llava',
  'vl',
  'moondream',
  'minicpm-v',
  'bakllava',
  'vision',
];

function isChatModel(model: OllamaModel): boolean {
  const name = (model.name || model.model || '').toLowerCase();
  return (
    !name.includes('-cloud') &&
    !name.includes('embed') &&
    !name.includes('minilm')
  );
}

function detectVisionFromMetadata(
  model: OllamaModel,
  showData?: {
    capabilities?: string[];
    details?: OllamaModel['details'];
    model_info?: Record<string, unknown>;
  }
): boolean {
  const caps = [
    ...(Array.isArray(model.capabilities) ? model.capabilities : []),
    ...(Array.isArray(showData?.capabilities) ? showData.capabilities : []),
  ].map((c) => c.toLowerCase());

  if (caps.includes('vision')) {
    return true;
  }

  const familyStrings = [
    model.name,
    model.details?.family,
    ...(Array.isArray(model.details?.families) ? model.details.families : []),
    showData?.details?.family,
    ...(Array.isArray(showData?.details?.families) ? showData.details.families : []),
    typeof showData?.model_info?.['general.architecture'] === 'string'
      ? showData.model_info['general.architecture']
      : undefined,
  ]
    .filter((v): v is string => Boolean(v))
    .map((v) => v.toLowerCase());

  return familyStrings.some((str) =>
    VISION_FAMILY_PATTERNS.some((pattern) => str.includes(pattern))
  );
}

function detectThinkingFromMetadata(
  model: OllamaModel,
  showData?: {
    capabilities?: string[];
    thinking?: ThinkingMetadata | null;
  }
): boolean {
  const thinkingObj = showData?.thinking;
  if (thinkingObj && Array.isArray(thinkingObj.values)) {
    const values = thinkingObj.values;
    if (values.length === 0) return false;
    if (values.length === 1 && values[0] === false) return false;
    return values.some((v) => v === true || typeof v === 'string');
  }

  const caps = [
    ...(Array.isArray(model.capabilities) ? model.capabilities : []),
    ...(Array.isArray(showData?.capabilities) ? showData.capabilities : []),
  ].map((c) => c.toLowerCase());

  return caps.includes('thinking');
}

function detectToolsFromMetadata(
  model: OllamaModel,
  showData?: {
    capabilities?: string[];
  }
): boolean {
  const caps = [
    ...(Array.isArray(model.capabilities) ? model.capabilities : []),
    ...(Array.isArray(showData?.capabilities) ? showData.capabilities : []),
  ].map((c) => c.toLowerCase());

  return caps.includes('tools');
}

export function resolveThinkParam(
  model: OllamaModel | null,
  mode: ThinkingMode
): ThinkingValue | undefined {
  if (!model || !model.supportsThinking) {
    return undefined;
  }

  const values = model.thinkingConfig?.values;
  if (!values || values.length === 0) {
    return mode === 'think';
  }

  const stringLevels = values.filter(
    (v): v is string => typeof v === 'string'
  );

  if (stringLevels.length > 0) {
    if (mode === 'fast') {
      if (values.includes(false)) return false;
      return stringLevels[0];
    }
    if (stringLevels.includes('medium')) return 'medium';
    if (typeof model.thinkingConfig?.default === 'string') {
      return model.thinkingConfig.default;
    }
    return stringLevels[stringLevels.length - 1];
  }

  return mode === 'think';
}

export function resolveFastThinkForTitle(
  model: OllamaModel | null
): ThinkingValue | undefined {
  return resolveThinkParam(model, 'fast');
}

async function enrichModelWithShow(model: OllamaModel): Promise<OllamaModel> {
  try {
    const res = await fetch('/api/show', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: model.name }),
    });
    if (!res.ok) {
      return {
        ...model,
        supportsVision: detectVisionFromMetadata(model),
        supportsThinking: detectThinkingFromMetadata(model),
        supportsTools: detectToolsFromMetadata(model),
        thinkingConfig: null,
      };
    }
    const showData = (await res.json()) as {
      capabilities?: string[];
      details?: OllamaModel['details'];
      thinking?: ThinkingMetadata | null;
      model_info?: Record<string, unknown>;
    };

    const mergedDetails = {
      ...model.details,
      ...showData.details,
      parameter_size:
        showData.details?.parameter_size || model.details?.parameter_size || '',
      quantization_level:
        showData.details?.quantization_level || model.details?.quantization_level || '',
    };

    return {
      ...model,
      capabilities: showData.capabilities ?? model.capabilities,
      details: mergedDetails,
      supportsVision: detectVisionFromMetadata(model, showData),
      supportsThinking: detectThinkingFromMetadata(model, showData),
      supportsTools: detectToolsFromMetadata(model, showData),
      thinkingConfig: showData.thinking ?? null,
    };
  } catch {
    return {
      ...model,
      supportsVision: detectVisionFromMetadata(model),
      supportsThinking: detectThinkingFromMetadata(model),
      supportsTools: detectToolsFromMetadata(model),
      thinkingConfig: null,
    };
  }
}

export function useModels() {
  const [models, setModels] = useState<OllamaModel[]>([]);
  const [selectedModel, setSelectedModelState] = useState<string>(DEFAULT_MODEL);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const setSelectedModel = useCallback((modelName: string) => {
    setSelectedModelState(modelName);
  }, []);

  const refreshModels = useCallback(async (preferredFromSettings?: string) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/tags');
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(
          body.error || `Failed to load local Ollama models (HTTP ${response.status})`
        );
      }

      const data = (await response.json()) as { models?: OllamaModel[] };
      const localModels = (data.models || []).filter(isChatModel);
      const enrichedModels = await Promise.all(localModels.map(enrichModelWithShow));
      setModels(enrichedModels);

      setSelectedModelState((current) => {
        const desired = preferredFromSettings || current;
        if (enrichedModels.some((m) => m.name === desired)) return desired;
        if (enrichedModels.some((m) => m.name === DEFAULT_MODEL)) return DEFAULT_MODEL;
        return enrichedModels[0]?.name || DEFAULT_MODEL;
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to connect to local Ollama server at http://localhost:11434.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshModels();
  }, [refreshModels]);

  const selectedModelInfo = useMemo(
    () => models.find((m) => m.name === selectedModel) ?? null,
    [models, selectedModel]
  );

  const visionModels = useMemo(
    () => models.filter((m) => m.supportsVision),
    [models]
  );

  return {
    models,
    selectedModel,
    selectedModelInfo,
    visionModels,
    setSelectedModel,
    loading,
    error,
    refreshModels,
  };
}
