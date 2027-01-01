import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Image as ImageIcon,
  Menu,
  MessageSquare,
  Moon,
  Pencil,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { Chat, SearchResult, Theme } from '../types';

interface SidebarProps {
  chats: Chat[];
  activeChatId: string | null;
  currentView?: 'chat' | 'images';
  collapsed: boolean;
  theme: Theme;
  onToggleCollapse: () => void;
  onExpandSidebar: () => void;
  onNewChat: () => void;
  onSelectChat: (chatId: string) => void;
  onSelectView?: (view: 'chat' | 'images') => void;
  onRenameChat: (chatId: string, newTitle: string) => void;
  onDeleteChat: (chatId: string) => void;
  onExportChatMarkdown?: (chatId: string) => void;
  availableUpdateVersion?: string | null;
  onOpenUpdateModal?: () => void;
  onToggleTheme: (buttonEl?: HTMLElement | null) => void;
  onOpenSettings: () => void;
}

function renderSnippet(snippet: string) {
  const parts = snippet.split(/(<mark>.*?<\/mark>)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('<mark>') && part.endsWith('</mark>')) {
      return (
        <mark key={idx} className="search-highlight">
          {part.slice(6, -7)}
        </mark>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function Sidebar({
  chats,
  activeChatId,
  currentView = 'chat',
  collapsed,
  theme,
  onToggleCollapse,
  onExpandSidebar,
  onNewChat,
  onSelectChat,
  onSelectView,
  onRenameChat,
  onDeleteChat,
  onExportChatMarkdown,
  availableUpdateVersion,
  onOpenUpdateModal,
  onToggleTheme,
  onOpenSettings,
}: SidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [pulsing, setPulsing] = useState(false);
  const themeBtnRef = useRef<HTMLButtonElement | null>(null);
  const pulseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current);
      }
    };
  }, []);

  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [editingId]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (collapsed) {
          onExpandSidebar();
        }
        window.setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 40);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [collapsed, onExpandSidebar]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearching(false);
      return;
    }

    setSearching(true);
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as { results?: SearchResult[] };
        setSearchResults(Array.isArray(data.results) ? data.results : []);
      } catch {
        // Ignore abort/network errors
      } finally {
        setSearching(false);
      }
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const startEditing = (chat: Chat) => {
    setEditingId(chat.id);
    setDraftTitle(chat.title);
  };

  const commitRename = () => {
    if (editingId) {
      onRenameChat(editingId, draftTitle);
      setEditingId(null);
      setDraftTitle('');
    }
  };

  const cancelRename = () => {
    setEditingId(null);
    setDraftTitle('');
  };

  const isFiltering = searchQuery.trim().length > 0;

  return (
    <>
      {!collapsed && (
        <div
          className="sidebar-backdrop"
          onClick={onToggleCollapse}
          aria-hidden="true"
        />
      )}
      <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`} aria-label="Chat navigation">
        <div className="sidebar-top">
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Menu size={20} />
          </button>
        </div>

        <button
          type="button"
          className="new-chat-btn"
          onClick={onNewChat}
          title="New chat"
          aria-label="New chat"
        >
          <Plus size={18} />
          {!collapsed && <span>New chat</span>}
        </button>

        {onSelectView && (
          <button
            type="button"
            className={`sidebar-nav-btn ${currentView === 'images' ? 'active' : ''}`}
            onClick={() => onSelectView(currentView === 'images' ? 'chat' : 'images')}
            title="Image Studio Gallery"
            aria-label="Image Studio Gallery"
            aria-current={currentView === 'images' ? 'page' : undefined}
          >
            <ImageIcon size={17} />
            {!collapsed && <span>Images</span>}
          </button>
        )}

        {!collapsed && (
          <>
            <div className="sidebar-search-wrap">
              <Search size={14} className="sidebar-search-icon" />
              <input
                ref={searchInputRef}
                type="text"
                className="sidebar-search-input"
                placeholder="Search chats (⌘K)"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setSearchQuery('');
                    searchInputRef.current?.blur();
                  }
                }}
                aria-label="Search chats"
              />
              {isFiltering && (
                <button
                  type="button"
                  className="sidebar-search-clear"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  title="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="sidebar-section-label">
              {isFiltering ? (searching ? 'Searching…' : 'Search results') : 'Recent'}
            </div>

            <div className="recent-list" role="list">
              {isFiltering ? (
                searchResults.length === 0 && !searching ? (
                  <div className="recent-empty">No matching chats</div>
                ) : (
                  searchResults.map((hit) => (
                    <button
                      key={hit.chatId}
                      type="button"
                      role="listitem"
                      className={`search-result-item ${
                        hit.chatId === activeChatId ? 'active' : ''
                      }`}
                      onClick={() => {
                        onSelectChat(hit.chatId);
                        setSearchQuery('');
                      }}
                    >
                      <span className="search-result-title">{hit.title}</span>
                      <span className="search-result-snippet">
                        {renderSnippet(hit.snippet)}
                      </span>
                    </button>
                  ))
                )
              ) : chats.length === 0 ? (
                <div className="recent-empty">No recent chats yet</div>
              ) : (
                chats.map((chat) => {
                  const isActive = currentView === 'chat' && chat.id === activeChatId;
                  const isEditing = chat.id === editingId;

                  return (
                    <div
                      key={chat.id}
                      role="listitem"
                      className={`recent-item ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        if (!isEditing) onSelectChat(chat.id);
                      }}
                    >
                      <MessageSquare size={15} className="recent-item-icon" />

                      {isEditing ? (
                        <>
                          <input
                            ref={renameInputRef}
                            type="text"
                            className="recent-rename-input"
                            value={draftTitle}
                            onChange={(e) => setDraftTitle(e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitRename();
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                cancelRename();
                              }
                            }}
                            aria-label="Rename chat"
                          />
                          <div className="recent-actions" style={{ opacity: 1 }}>
                            <button
                              type="button"
                              className="recent-action-btn"
                              title="Save"
                              aria-label="Save chat name"
                              onClick={(e) => {
                                e.stopPropagation();
                                commitRename();
                              }}
                            >
                              <Check size={14} />
                            </button>
                            <button
                              type="button"
                              className="recent-action-btn"
                              title="Cancel"
                              aria-label="Cancel rename"
                              onClick={(e) => {
                                e.stopPropagation();
                                cancelRename();
                              }}
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="recent-item-title" title={chat.title}>
                            {chat.title}
                          </span>
                          <div className="recent-actions">
                            {onExportChatMarkdown && (
                              <button
                                type="button"
                                className="recent-action-btn"
                                title="Export as Markdown"
                                aria-label={`Export ${chat.title} as Markdown`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onExportChatMarkdown(chat.id);
                                }}
                              >
                                <Download size={13} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="recent-action-btn"
                              title="Rename chat"
                              aria-label={`Rename ${chat.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                startEditing(chat);
                              }}
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="recent-action-btn delete"
                              title="Delete chat"
                              aria-label={`Delete ${chat.title}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteChat(chat.id);
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        <div className="sidebar-footer">
          {availableUpdateVersion && onOpenUpdateModal && (
            <button
              type="button"
              className="sidebar-update-pill"
              onClick={onOpenUpdateModal}
              title={`Update available: v${availableUpdateVersion}`}
              aria-label={`Update available: v${availableUpdateVersion}`}
            >
              <span className="sidebar-update-dot" />
              {!collapsed && <span>v{availableUpdateVersion}</span>}
            </button>
          )}
          <button
            type="button"
            className="theme-toggle-btn"
            onClick={onOpenSettings}
            title="Settings"
            aria-label="Settings"
          >
            <Settings size={18} />
            {!collapsed && <span>Settings</span>}
          </button>
          <button
            ref={themeBtnRef}
            type="button"
            className="theme-toggle-btn theme-toggle-pulse"
            data-pulsing={pulsing ? 'true' : undefined}
            onClick={(e) => {
              if (pulseTimerRef.current !== null) {
                window.clearTimeout(pulseTimerRef.current);
              }
              setPulsing(false);
              window.requestAnimationFrame(() => {
                setPulsing(true);
              });
              pulseTimerRef.current = window.setTimeout(() => {
                setPulsing(false);
                pulseTimerRef.current = null;
              }, 560);
              onToggleTheme(e.currentTarget);
            }}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            <span key={theme} className="theme-toggle-icon">
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </span>
            {!collapsed && <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>}
          </button>
        </div>
      </aside>
    </>
  );
}
