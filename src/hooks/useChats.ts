import { useCallback, useMemo, useRef, useState } from 'react';
import type {
  Chat,
  ChatAttachment,
  GeneratedImageRecord,
  ImageGenerationProgress,
  Message,
  RagSource,
  ToolTraceItem,
} from '../types';

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function deriveChatTitle(prompt: string): string {
  const cleaned = prompt.trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'New chat';
  return cleaned.length > 44 ? `${cleaned.slice(0, 44).trimEnd()}…` : cleaned;
}

export function useChats() {
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const persistTimersRef = useRef<Map<string, number>>(new Map());
  const chatsRef = useRef<Chat[]>([]);
  chatsRef.current = chats;

  const loadChats = useCallback(async () => {
    try {
      const res = await fetch('/api/chats');
      if (!res.ok) return;
      const data = (await res.json()) as { chats?: Chat[] };
      if (Array.isArray(data.chats)) {
        setChats(data.chats);
      }
    } catch {
      // Ignore transient errors
    }
  }, []);

  const sortedChats = useMemo(
    () => [...chats].sort((a, b) => b.updatedAt - a.updatedAt),
    [chats]
  );

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) ?? null,
    [chats, activeChatId]
  );

  const startNewChat = useCallback(() => {
    setActiveChatId(null);
  }, []);

  const selectChat = useCallback((chatId: string) => {
    setActiveChatId(chatId);
  }, []);

  const createChatWithInitialMessages = useCallback(
    (
      title: string,
      model: string,
      initialMessages: Message[],
      idOverride?: string,
      attachments?: ChatAttachment[]
    ): Chat => {
      const now = Date.now();
      const newChat: Chat = {
        id: idOverride || createId(),
        title,
        model,
        messages: initialMessages,
        ...(attachments && attachments.length > 0 ? { attachments } : {}),
        createdAt: now,
        updatedAt: now,
      };
      setChats((prev) => [newChat, ...prev]);
      setActiveChatId(newChat.id);

      void fetch('/api/chats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newChat),
      }).catch(() => {});

      return newChat;
    },
    []
  );

  const addMessagesToChat = useCallback(
    (chatId: string, newMessages: Message[], model?: string) => {
      const now = Date.now();
      setChats((prev) =>
        prev.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                model: model ?? chat.model,
                messages: [...chat.messages, ...newMessages],
                updatedAt: now,
              }
            : chat
        )
      );

      void fetch(`/api/chats/${encodeURIComponent(chatId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: newMessages, model }),
      }).catch(() => {});
    },
    []
  );

  const persistSingleMessageNow = useCallback(
    (
      chatId: string,
      messageId: string,
      patch: {
        content?: string;
        thinking?: string;
        sources?: RagSource[];
        toolCalls?: ToolTraceItem[];
        generatedImage?: GeneratedImageRecord;
      }
    ) => {
      const existingTimer = persistTimersRef.current.get(messageId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
        persistTimersRef.current.delete(messageId);
      }

      void fetch(
        `/api/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        }
      ).catch(() => {});
    },
    []
  );

  const updateMessage = useCallback(
    (
      chatId: string,
      messageId: string,
      patch: {
        content: string;
        thinking?: string;
        thinkingDurationSec?: number;
        toolCalls?: ToolTraceItem[];
        toolWarning?: string;
        generatedImage?: GeneratedImageRecord;
        imageProgress?: ImageGenerationProgress;
        isError?: boolean;
      },
      immediatePersist = false
    ) => {
      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== chatId) return chat;
          return {
            ...chat,
            updatedAt: Date.now(),
            messages: chat.messages.map((msg) =>
              msg.id === messageId
                ? {
                    ...msg,
                    content: patch.content,
                    ...(patch.thinking !== undefined ? { thinking: patch.thinking } : {}),
                    ...(patch.thinkingDurationSec !== undefined
                      ? { thinkingDurationSec: patch.thinkingDurationSec }
                      : {}),
                    ...(patch.toolCalls !== undefined
                      ? { toolCalls: patch.toolCalls }
                      : {}),
                    ...(patch.toolWarning !== undefined
                      ? { toolWarning: patch.toolWarning }
                      : {}),
                    ...(patch.generatedImage !== undefined
                      ? { generatedImage: patch.generatedImage }
                      : {}),
                    ...('imageProgress' in patch ? { imageProgress: patch.imageProgress } : {}),
                    ...(patch.isError !== undefined ? { isError: patch.isError } : {}),
                  }
                : msg
            ),
          };
        })
      );

      if (immediatePersist) {
        persistSingleMessageNow(chatId, messageId, {
          content: patch.content,
          ...(patch.thinking !== undefined ? { thinking: patch.thinking } : {}),
          ...(patch.toolCalls !== undefined ? { toolCalls: patch.toolCalls } : {}),
          ...(patch.generatedImage !== undefined
            ? { generatedImage: patch.generatedImage }
            : {}),
        });
      } else {
        const existingTimer = persistTimersRef.current.get(messageId);
        if (existingTimer === undefined) {
          const t = window.setTimeout(() => {
            persistTimersRef.current.delete(messageId);
            void fetch(
              `/api/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}`,
              {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  content: patch.content,
                  ...(patch.thinking !== undefined ? { thinking: patch.thinking } : {}),
                  ...(patch.toolCalls !== undefined ? { toolCalls: patch.toolCalls } : {}),
                }),
              }
            ).catch(() => {});
          }, 350);
          persistTimersRef.current.set(messageId, t);
        }
      }
    },
    [persistSingleMessageNow]
  );

  const setMessageSources = useCallback(
    (chatId: string, messageId: string, sources: RagSource[]) => {
      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== chatId) return chat;
          return {
            ...chat,
            messages: chat.messages.map((msg) =>
              msg.id === messageId ? { ...msg, sources } : msg
            ),
          };
        })
      );
      persistSingleMessageNow(chatId, messageId, { sources });
    },
    [persistSingleMessageNow]
  );

  const updateChatAttachments = useCallback(
    (chatId: string, updater: (prev: ChatAttachment[]) => ChatAttachment[]) => {
      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== chatId) return chat;
          return {
            ...chat,
            attachments: updater(chat.attachments ?? []),
          };
        })
      );
    },
    []
  );

  const replaceMessagesFrom = useCallback(
    (chatId: string, keepCount: number, newAssistantMessage: Message, model?: string) => {
      const now = Date.now();
      const target = chatsRef.current.find((c) => c.id === chatId);
      const nextMessages = target
        ? [...target.messages.slice(0, keepCount), newAssistantMessage]
        : [newAssistantMessage];

      setChats((prev) =>
        prev.map((chat) =>
          chat.id === chatId
            ? {
                ...chat,
                model: model ?? chat.model,
                messages: [...chat.messages.slice(0, keepCount), newAssistantMessage],
                updatedAt: now,
              }
            : chat
        )
      );

      void fetch(`/api/chats/${encodeURIComponent(chatId)}/messages`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: nextMessages, model }),
      }).catch(() => {});
    },
    []
  );

  const renameChat = useCallback((chatId: string, newTitle: string) => {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    setChats((prev) =>
      prev.map((chat) =>
        chat.id === chatId
          ? { ...chat, title: trimmed, titleCustomized: true, updatedAt: Date.now() }
          : chat
      )
    );

    void fetch(`/api/chats/${encodeURIComponent(chatId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: trimmed, titleCustomized: true }),
    }).catch(() => {});
  }, []);

  const setAutoGeneratedTitle = useCallback((chatId: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const target = chatsRef.current.find((c) => c.id === chatId);
    if (target?.titleCustomized) return;

    setChats((prev) =>
      prev.map((chat) =>
        chat.id === chatId && !chat.titleCustomized
          ? { ...chat, title: trimmed }
          : chat
      )
    );

    void fetch(`/api/chats/${encodeURIComponent(chatId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: trimmed, titleCustomized: false }),
    }).catch(() => {});
  }, []);

  const branchFromUserMessage = useCallback(
    (
      chatId: string,
      userMessageId: string,
      newContent: string,
      newAssistantMessage: Message,
      model?: string
    ) => {
      const trimmed = newContent.trim();
      const now = Date.now();
      const target = chatsRef.current.find((c) => c.id === chatId);
      const targetIdx = target
        ? target.messages.findIndex((m) => m.id === userMessageId)
        : -1;
      const branchedMessages =
        target && targetIdx !== -1
          ? [
              ...target.messages.slice(0, targetIdx),
              { ...target.messages[targetIdx], content: trimmed },
              newAssistantMessage,
            ]
          : null;

      setChats((prev) =>
        prev.map((chat) => {
          if (chat.id !== chatId) return chat;
          const idx = chat.messages.findIndex((m) => m.id === userMessageId);
          if (idx === -1) return chat;
          const updatedUserMessage: Message = {
            ...chat.messages[idx],
            content: trimmed,
          };
          return {
            ...chat,
            model: model ?? chat.model,
            messages: [
              ...chat.messages.slice(0, idx),
              updatedUserMessage,
              newAssistantMessage,
            ],
            updatedAt: now,
          };
        })
      );

      if (branchedMessages) {
        void fetch(`/api/chats/${encodeURIComponent(chatId)}/messages`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: branchedMessages, model }),
        }).catch(() => {});
      }
    },
    []
  );

  const deleteChat = useCallback((chatId: string) => {
    setChats((prev) => prev.filter((chat) => chat.id !== chatId));
    setActiveChatId((current) => (current === chatId ? null : current));

    void fetch(`/api/chats/${encodeURIComponent(chatId)}`, {
      method: 'DELETE',
    }).catch(() => {});
  }, []);

  return {
    chats: sortedChats,
    activeChat,
    activeChatId,
    loadChats,
    startNewChat,
    selectChat,
    createChatWithInitialMessages,
    addMessagesToChat,
    updateMessage,
    persistSingleMessageNow,
    setMessageSources,
    updateChatAttachments,
    replaceMessagesFrom,
    renameChat,
    setAutoGeneratedTitle,
    branchFromUserMessage,
    deleteChat,
    createId,
  };
}
