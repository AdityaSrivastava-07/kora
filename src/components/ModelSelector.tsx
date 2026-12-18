import { useEffect, useRef, useState } from 'react';
import { Brain, Check, ChevronDown, Eye, RefreshCw, Wrench } from 'lucide-react';
import type { OllamaModel } from '../types';

interface ModelSelectorProps {
  models: OllamaModel[];
  selectedModel: string;
  loading: boolean;
  onSelectModel: (modelName: string) => void;
  onRefresh: () => void;
}

export function ModelSelector({
  models,
  selectedModel,
  loading,
  onSelectModel,
  onRefresh,
}: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className="model-selector" ref={containerRef}>
      <button
        type="button"
        className="model-trigger"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title="Select local Ollama model"
      >
        <span className="model-trigger-name">{selectedModel}</span>
        <ChevronDown size={15} />
      </button>

      {open && (
        <div className="model-dropdown" role="listbox" aria-label="Local Ollama models">
          <div className="model-dropdown-header">
            <span>Local Ollama models</span>
            <button
              type="button"
              className="model-refresh-btn"
              onClick={onRefresh}
              title="Refresh models"
              aria-label="Refresh local models"
            >
              <RefreshCw size={13} className={loading ? 'sparkle-pulsing' : ''} />
            </button>
          </div>

          {models.length === 0 ? (
            <div className="model-empty">
              {loading
                ? 'Loading local models…'
                : 'No local models found. Make sure Ollama is running and has a local model installed.'}
            </div>
          ) : (
            models.map((model) => {
              const isSelected = model.name === selectedModel;
              const meta = [model.details?.parameter_size, model.details?.quantization_level]
                .filter(Boolean)
                .join(' · ');

              return (
                <button
                  key={model.name}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`model-option ${isSelected ? 'selected' : ''}`}
                  onClick={() => {
                    onSelectModel(model.name);
                    setOpen(false);
                  }}
                >
                  <div className="model-option-meta">
                    <div className="model-option-name-row">
                      <span className="model-option-name">{model.name}</span>
                      {model.supportsVision && (
                        <span
                          className="model-vision-badge"
                          title="Supports vision / image understanding"
                          aria-label="Vision capable"
                        >
                          <Eye size={13} />
                        </span>
                      )}
                      {model.supportsThinking && (
                        <span
                          className="model-thinking-badge"
                          title="Supports thinking mode"
                          aria-label="Thinking capable"
                        >
                          <Brain size={13} />
                        </span>
                      )}
                      {model.supportsTools && (
                        <span
                          className="model-tools-badge"
                          title="Supports tool calling"
                          aria-label="Tool calling capable"
                        >
                          <Wrench size={12} />
                        </span>
                      )}
                    </div>
                    {meta && <span className="model-option-sub">{meta}</span>}
                  </div>
                  {isSelected && <Check size={15} />}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
