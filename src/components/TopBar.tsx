import { Menu } from 'lucide-react';
import type { OllamaModel } from '../types';
import { KoraLogo } from './KoraLogo';
import { ModelSelector } from './ModelSelector';

interface TopBarProps {
  models: OllamaModel[];
  selectedModel: string;
  loadingModels: boolean;
  onSelectModel: (modelName: string) => void;
  onRefreshModels: () => void;
  onOpenMobileSidebar: () => void;
}

export function TopBar({
  models,
  selectedModel,
  loadingModels,
  onSelectModel,
  onRefreshModels,
  onOpenMobileSidebar,
}: TopBarProps) {
  return (
    <header className="top-bar">
      <div className="top-bar-left">
        <button
          type="button"
          className="icon-btn mobile-menu-btn"
          onClick={onOpenMobileSidebar}
          aria-label="Open sidebar"
          title="Open sidebar"
        >
          <Menu size={20} />
        </button>
        <div className="brand-mark">
          <KoraLogo size={28} isLoading={false} />
          <span className="wordmark">Kora</span>
        </div>
        <ModelSelector
          models={models}
          selectedModel={selectedModel}
          loading={loadingModels}
          onSelectModel={onSelectModel}
          onRefresh={onRefreshModels}
        />
      </div>
    </header>
  );
}
