import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { CARD_BY_ID, type Card } from "@/data/catalog";
import { applyDeckToggle, sanitizeDeck, type DeckNoteTone } from "@/lib/deck";

const MAX_RECENT = 50;

export type DeckNote = { key: number; text: string; tone: DeckNoteTone };

type ScoutState = {
  query: string;
  selectedId: string | null;
  recents: string[];
  deck: string[];
  deckNote: DeckNote | null;
  setQuery: (q: string) => void;
  select: (id: string | null) => void;
  touchRecent: (id: string) => void;
  toggleDeck: (id: string) => void;
  removeDeck: (id: string) => void;
  clearDeck: () => void;
  clearDeckNote: (key: number) => void;
};

let deckNoteSeq = 0;

function note(text: string, tone: DeckNoteTone): DeckNote {
  deckNoteSeq += 1;
  return { key: deckNoteSeq, text, tone };
}

function cardsFromIds(value: unknown): Card[] {
  if (!Array.isArray(value)) return [];
  const cards: Card[] = [];
  for (const id of value) {
    if (typeof id !== "string") continue;
    const card = CARD_BY_ID[id];
    if (card) cards.push(card);
  }
  return sanitizeDeck(cards);
}

function idsFrom(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((id): id is string => typeof id === "string").slice(0, MAX_RECENT);
}

/** localStorage.setItem blocks the Android WebView. Batch deck writes so 移除 paints first. */
function deferredLocalStorage() {
  let timer = 0;
  let pending: { name: string; value: string } | null = null;
  const flush = () => {
    if (!pending) return;
    const next = pending;
    pending = null;
    localStorage.setItem(next.name, next.value);
  };
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", flush);
    window.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
    });
  }
  return {
    getItem: (name: string) => localStorage.getItem(name),
    setItem: (name: string, value: string) => {
      pending = { name, value };
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, 250);
    },
    removeItem: (name: string) => {
      window.clearTimeout(timer);
      pending = null;
      localStorage.removeItem(name);
    },
  };
}

export const useScout = create<ScoutState>()(
  persist(
    (set, get) => ({
      query: "",
      selectedId: null,
      recents: [],
      deck: [],
      deckNote: null,
      setQuery: (query) => set({ query }),
      select: (selectedId) => {
        if (selectedId) get().touchRecent(selectedId);
        set({ selectedId });
      },
      touchRecent: (id) => {
        const next = [id, ...get().recents.filter((x) => x !== id)].slice(0, MAX_RECENT);
        set({ recents: next });
      },
      toggleDeck: (id) => {
        const card = CARD_BY_ID[id];
        if (!card) return;
        const cards = cardsFromIds(get().deck);
        const result = applyDeckToggle(cards, card);
        const added = !cards.some((item) => item.id === id) && result.deck.some((item) => item.id === id);
        if (added) get().touchRecent(id);
        set({
          deck: result.deck.map((item) => item.id),
          deckNote: note(result.note, result.tone),
        });
      },
      removeDeck: (id) => {
        const deck = get().deck;
        if (!deck.includes(id)) return;
        set({ deck: deck.filter((item) => item !== id) });
      },
      clearDeck: () => set({ deck: [] }),
      clearDeckNote: (key) => {
        if (get().deckNote?.key === key) set({ deckNote: null });
      },
    }),
    {
      name: "eiketsu-scout",
      skipHydration: true,
      storage: createJSONStorage(deferredLocalStorage),
      partialize: (s) => ({
        recents: s.recents,
        deck: s.deck,
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as { recents?: unknown; deck?: unknown };
        return {
          ...current,
          recents: Array.isArray(saved.recents) ? idsFrom(saved.recents) : current.recents,
          deck: cardsFromIds(saved.deck).map((card) => card.id),
        };
      },
    },
  ),
);
