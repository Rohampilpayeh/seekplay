import { create } from "zustand";
import { toast } from "sonner";
import { api, isPreview, onMessages, onSnapshot, onToast } from "@/services/bridge";
import { emptySnapshot } from "@/services/defaults";
import type { AppSettings, AppSnapshot, ChatDraft, ChatMessage, JoinRequest } from "@/types";

interface AppState {
  snapshot: AppSnapshot;
  ready: boolean;
  error: string | null;
  preview: boolean;
  messages: Record<string, ChatMessage[]>;
  messagesLoading: Record<string, boolean>;
  initialize: () => Promise<void>;
  apply: (snapshot: AppSnapshot) => void;
  replace: (snapshot: AppSnapshot) => void;
  refresh: () => Promise<void>;
  updateSettings: (mutate: (settings: AppSettings) => void, persist?: boolean) => void;
  saveSettings: (settings: AppSettings) => Promise<void>;
  flushSettings: () => void;
  loadMessages: (roomId: string) => Promise<void>;
  sendMessage: (roomId: string, draft: ChatDraft) => Promise<void>;
  setMessages: (roomId: string, messages: ChatMessage[]) => void;
  dismissJoinRequest: (requestId: string) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

export const useAppStore = create<AppState>((set, get) => {
  let saveTimer: number | undefined;
  // Settings are edited faster than they can be persisted. While a save is in flight, keep the
  // optimistic local copy instead of letting a state broadcast from the backend roll it back.
  let settingsDirty = false;
  let settingsRevision = 0;
  let initializing: Promise<void> | null = null;
  let initialized = false;
  let listenersReady = false;

  const mergeSnapshot = (state: AppState, snapshot: AppSnapshot): AppSnapshot =>
    settingsDirty ? { ...snapshot, settings: state.snapshot.settings } : snapshot;

  const persistSettings = () => {
    settingsDirty = true;
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      const settings = get().snapshot.settings;
      const revision = ++settingsRevision;
      api
        .saveSettings(settings)
        .then((next) => {
          if (revision !== settingsRevision) return;
          settingsDirty = false;
          set((state) => ({ snapshot: { ...state.snapshot, settings: next.settings } }));
        })
        .catch((error: unknown) => toast.error(errorMessage(error)));
    }, 400);
  };

  return {
    snapshot: emptySnapshot(),
    ready: false,
    error: null,
    preview: isPreview,
    messages: {},
    messagesLoading: {},

    initialize: () => {
      if (initialized) return Promise.resolve();
      if (initializing) return initializing;
      initializing = (async () => {
        if (!listenersReady) {
          await onSnapshot((snapshot) =>
            set((state) => ({
              snapshot: mergeSnapshot(state, snapshot),
              ready: true,
              error: null,
            })),
          );
          await onMessages((event) => {
            set((state) => ({ messages: { ...state.messages, [event.roomId]: event.messages } }));
          });
          await onToast((payload) => {
            if (payload.tone === "error") toast.error(payload.title, { description: payload.body });
            else if (payload.tone === "success")
              toast.success(payload.title, { description: payload.body });
            else toast(payload.title, { description: payload.body });
          });
          listenersReady = true;
        }
        const snapshot = await api.snapshot();
        settingsDirty = false;
        set({ snapshot, ready: true, error: null });
        initialized = true;
        if (snapshot.activeRoomId) void get().loadMessages(snapshot.activeRoomId);
      })()
        .catch((error: unknown) => {
          set({ ready: true, error: errorMessage(error) });
        })
        .finally(() => {
          initializing = null;
        });
      return initializing;
    },

    apply: (snapshot) => {
      set((state) => ({ snapshot: mergeSnapshot(state, snapshot) }));
    },

    /** Used after the local profile is deleted, so an in-flight settings save cannot restore it. */
    replace: (snapshot) => {
      window.clearTimeout(saveTimer);
      settingsRevision += 1;
      settingsDirty = false;
      set({ snapshot, ready: true, error: null });
    },

    refresh: async () => {
      try {
        const snapshot = await api.snapshot();
        set((state) => ({ snapshot: mergeSnapshot(state, snapshot), error: null }));
      } catch (error) {
        set({ error: errorMessage(error) });
      }
    },

    updateSettings: (mutate, persist = true) => {
      const current = get().snapshot;
      const next = structuredClone(current.settings);
      mutate(next);
      if (persist) settingsDirty = true;
      set({ snapshot: { ...current, settings: next } });
      if (persist) persistSettings();
    },

    saveSettings: async (settings) => {
      const current = get().snapshot;
      settingsDirty = true;
      set({ snapshot: { ...current, settings } });
      try {
        const next = await api.saveSettings(settings);
        settingsDirty = false;
        set((state) => ({ snapshot: { ...state.snapshot, settings: next.settings } }));
      } catch (error) {
        toast.error("Settings were not saved", { description: errorMessage(error) });
      }
    },

    flushSettings: () => {
      if (!settingsDirty) return;
      window.clearTimeout(saveTimer);
      const settings = get().snapshot.settings;
      const revision = ++settingsRevision;
      void api
        .saveSettings(settings)
        .then(() => {
          if (revision === settingsRevision) settingsDirty = false;
        })
        .catch((error: unknown) => toast.error(errorMessage(error)));
    },

    loadMessages: async (roomId) => {
      set((state) => ({ messagesLoading: { ...state.messagesLoading, [roomId]: true } }));
      try {
        const list = await api.getMessages(roomId);
        set((state) => ({
          messages: { ...state.messages, [roomId]: list },
          messagesLoading: { ...state.messagesLoading, [roomId]: false },
        }));
      } catch {
        set((state) => ({ messagesLoading: { ...state.messagesLoading, [roomId]: false } }));
      }
    },

    sendMessage: async (roomId, draft) => {
      try {
        await api.sendChat(roomId, draft);
        const list = await api.getMessages(roomId);
        set((state) => ({ messages: { ...state.messages, [roomId]: list } }));
      } catch (error) {
        toast.error("Message not sent", { description: errorMessage(error) });
        throw error;
      }
    },

    setMessages: (roomId, messages) =>
      set((state) => ({ messages: { ...state.messages, [roomId]: messages } })),

    dismissJoinRequest: (requestId) =>
      set((state) => ({
        snapshot: {
          ...state.snapshot,
          joinRequests: state.snapshot.joinRequests.filter(
            (request: JoinRequest) => request.id !== requestId,
          ),
        },
      })),
  };
});

const EMPTY_MESSAGES: ChatMessage[] = [];

export function useRoomMessages(roomId: string | null): ChatMessage[] {
  // Returning a fresh `[]` from the selector makes zustand think the snapshot changed on every
  // render, which locks React in an update loop when a room has no chat history yet.
  return useAppStore((state) =>
    roomId ? (state.messages[roomId] ?? EMPTY_MESSAGES) : EMPTY_MESSAGES,
  );
}

export async function perform<T>(
  action: () => Promise<T>,
  options?: { success?: string; error?: string },
): Promise<T | null> {
  try {
    return await action();
  } catch (error) {
    toast.error(options?.error ?? "Action failed", { description: errorMessage(error) });
    return null;
  }
}
