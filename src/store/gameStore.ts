import { create } from 'zustand';
import type { ChatMessage, EmojiEvent, RoomStateResponse, SessionInfo } from '@/types/game';

interface ToastMsg { id: string; text: string; tone: 'info' | 'error' | 'success'; }

interface GameStore {
  session: SessionInfo | null;
  state: RoomStateResponse | null;
  chat: ChatMessage[];
  emojis: EmojiEvent[];
  lastMoveSeen: string | null;
  toasts: ToastMsg[];
  connection: 'online' | 'reconnecting' | 'offline';
  selectedCardIds: string[];
  // Optimistic: card IDs removed from hand display immediately on play click
  optimisticRemovedIds: string[];
  wasKicked: boolean;

  setSession: (s: SessionInfo | null) => void;
  setState: (s: RoomStateResponse) => void;
  setChat: (c: ChatMessage[]) => void;
  appendChat: (msgs: ChatMessage[]) => void;
  pushEmoji: (e: EmojiEvent) => void;
  toggleCard: (id: string) => void;
  clearSelection: () => void;
  pushToast: (text: string, tone?: ToastMsg['tone']) => void;
  dismissToast: (id: string) => void;
  setConnection: (c: GameStore['connection']) => void;
  setOptimisticRemoved: (ids: string[]) => void;
  clearOptimisticRemoved: () => void;
  setWasKicked: (v: boolean) => void;
  reset: () => void;
}

export const useGameStore = create<GameStore>((set, get) => ({
  session: null,
  state: null,
  chat: [],
  emojis: [],
  lastMoveSeen: null,
  toasts: [],
  connection: 'online',
  selectedCardIds: [],
  optimisticRemovedIds: [],
  wasKicked: false,

  setSession: (s) => set({ session: s }),
  setState: (s) => set({ state: s }),
  setChat: (c) => set({ chat: c }),
  appendChat: (msgs) => {
    const current = get().chat;
    const existingIds = new Set(current.map((m) => m.id));
    const fresh = msgs.filter((m) => !existingIds.has(m.id));
    if (fresh.length > 0) set({ chat: [...current, ...fresh] });
  },
  pushEmoji: (e) => {
    set({ emojis: [...get().emojis, e] });
    setTimeout(() => set({ emojis: get().emojis.filter((x) => x.id !== e.id) }), 2800);
  },
  toggleCard: (id) => {
    const sel = get().selectedCardIds;
    set({ selectedCardIds: sel.includes(id) ? sel.filter((c) => c !== id) : [...sel, id] });
  },
  clearSelection: () => set({ selectedCardIds: [] }),
  pushToast: (text, tone = 'info') => {
    const id = crypto.randomUUID();
    set({ toasts: [...get().toasts, { id, text, tone }] });
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), 3500);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  setConnection: (c) => set({ connection: c }),
  setOptimisticRemoved: (ids) => set({ optimisticRemovedIds: ids }),
  clearOptimisticRemoved: () => set({ optimisticRemovedIds: [] }),
  setWasKicked: (v) => set({ wasKicked: v }),
  reset: () => set({ state: null, chat: [], emojis: [], selectedCardIds: [], lastMoveSeen: null, optimisticRemovedIds: [], wasKicked: false }),
}));
