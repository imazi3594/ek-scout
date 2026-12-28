import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BookOpen, ChevronDown, ChevronUp, Clock, Dices, Download, Info, Search, Wrench, X } from "lucide-react";
import {
  CARD_BY_ID,
  CARDS,
  COLOR_BAR,
  COLORS,
  COSTS,
  compareCatalog,
  formatCost,
  PERIODS,
  RARITIES,
  RARITY_CHIP,
  SKILLS,
  STRAT_CATS,
  UNITS,
  UNIT_SHORT,
  type ColorName,
  type Card,
} from "@/data/catalog";
import { filterCards, searchCards } from "@/lib/search";
import { recentNewCards } from "@/data/recent-cards";
import { translateCat } from "@/data/translate";
import { useScout } from "@/lib/store";
import { Input } from "@/components/ui/input";
import { CardDetail } from "@/components/card-detail";
import { CardThemeBackdrop, HomeWash } from "@/components/card-theme";
import { CostPips } from "@/components/card-identity";
import { CardHitRow } from "@/components/card-hit-row";
import { UnitIcon } from "@/components/unit-icon";
import { AboutPage } from "@/components/about-page";
import { ChangelogPage } from "@/components/changelog-page";
import { GuidePage, ToolsPage, type ToolId } from "@/components/guide-page";
import { DeckCountBadge } from "@/components/deck-sim";
import { cn } from "@/lib/utils";
import { deviceKind, initInstallCapture, isStandalone, subscribeInstall, type BeforeInstall } from "@/lib/install";
import { restoreTextSelect } from "@/lib/text-select";
import type { GuideTopic } from "@/data/guide";

const StableCardDetail = memo(CardDetail);
const HIT_ROW_H = 56;

const VirtualCardList = memo(function VirtualCardList({
  cards,
  selectedId,
  onOpen,
}: {
  cards: Card[];
  selectedId: string | null;
  onOpen: (id: string) => void;
}) {
  const ref = useRef<HTMLUListElement>(null);
  const [windowed, setWindowed] = useState({ start: 0, end: 16 });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const start = Math.max(0, Math.floor(el.scrollTop / HIT_ROW_H) - 6);
    const end = Math.min(cards.length, start + Math.ceil(el.clientHeight / HIT_ROW_H) + 12);
    setWindowed((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, [cards.length]);

  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return;
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [update]);

  const listKey = `${cards.length}:${cards[0]?.id ?? ""}:${cards[cards.length - 1]?.id ?? ""}`;
  useEffect(() => {
    const el = ref.current;
    if (el) el.scrollTop = 0;
    setWindowed({ start: 0, end: 16 });
  }, [listKey]);

  const start = Math.min(windowed.start, cards.length);
  const end = Math.max(start, Math.min(windowed.end, cards.length));
  return (
    <ul ref={ref} className="h-full overflow-y-auto overscroll-contain px-2 py-2 sm:px-4">
      <li style={{ height: start * HIT_ROW_H }} aria-hidden />
      {cards.slice(start, end).map((card) => (
        <li key={card.id}>
          <CardHitRow card={card} active={card.id === selectedId} onOpen={onOpen} />
        </li>
      ))}
      <li style={{ height: Math.max(0, cards.length - end) * HIT_ROW_H }} aria-hidden />
    </ul>
  );
});

initInstallCapture();

type Tab = "search" | "recents" | "tools" | "skills";
const TABS: Tab[] = ["search", "recents", "tools", "skills"];
const DUR_LO = 0;
const DUR_HI = 99;
const MORALE_LO = 1;
const MORALE_HI = 10;
const STAT_LO = 1;
const STAT_HI = 12;
type SortKey = "power" | "intel" | "cost" | "morale";
type SortDir = "asc" | "desc";
type SortRule = { key: SortKey; dir: SortDir };
const SORTS: { key: SortKey; label: string }[] = [
  { key: "power", label: "武力" },
  { key: "intel", label: "知力" },
  { key: "cost", label: "成本" },
  { key: "morale", label: "士氣" },
];
type Hist =
  | { v: "root" }
  | { v: "home" }
  | { v: "card"; id: string }
  | { v: "skills" }
  | { v: "guide"; topic: GuideTopic }
  | { v: "recents" }
  | { v: "tools" }
  | { v: "tool"; id: ToolId }
  | { v: "about" }
  | { v: "changelog" };

function histOf(tab: Tab, selectedId: string | null, guideTopic: GuideTopic | null, toolPage: ToolId | null): Hist {
  if (tab === "skills") return guideTopic ? { v: "guide", topic: guideTopic } : { v: "skills" };
  if (tab === "tools") return toolPage ? { v: "tool", id: toolPage } : { v: "tools" };
  if (tab === "recents") return { v: "recents" };
  if (selectedId) return { v: "card", id: selectedId };
  return { v: "home" };
}

function sameHist(a: Hist, b: Hist): boolean {
  if (a.v !== b.v) return false;
  if (a.v === "card" && b.v === "card") return a.id === b.id;
  if (a.v === "guide" && b.v === "guide") return a.topic === b.topic;
  if (a.v === "tool" && b.v === "tool") return a.id === b.id;
  return true;
}

export function ScoutApp() {
  const [tab, setTab] = useState<Tab>("search");
  const [colors, setColors] = useState<ColorName[]>([]);
  const [periods, setPeriods] = useState<string[]>([]);
  const [units, setUnits] = useState<string[]>([]);
  const [skills, setSkills] = useState<number[]>([]);
  const [skillMode, setSkillMode] = useState<"or" | "and">("or");
  const [rarities, setRarities] = useState<string[]>([]);
  const [stratCats, setStratCats] = useState<string[]>([]);
  const [stratMode, setStratMode] = useState<"or" | "and">("or");
  const [costs, setCosts] = useState<number[]>([]);
  const [durMin, setDurMin] = useState(DUR_LO);
  const [durMax, setDurMax] = useState(DUR_HI);
  const [moraleMin, setMoraleMin] = useState(MORALE_LO);
  const [moraleMax, setMoraleMax] = useState(MORALE_HI);
  const [powerMin, setPowerMin] = useState(STAT_LO);
  const [powerMax, setPowerMax] = useState(STAT_HI);
  const [intelMin, setIntelMin] = useState(STAT_LO);
  const [intelMax, setIntelMax] = useState(STAT_HI);
  const [pickPower, setPickPower] = useState<number | null>(null);
  const [pickIntel, setPickIntel] = useState<number | null>(null);
  const [statMode, setStatMode] = useState(false);
  const [statReady, setStatReady] = useState(false);
  const [sorts, setSorts] = useState<SortRule[]>([]);
  const [recentOn, setRecentOn] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [morePhase, setMorePhase] = useState<"closed" | "opening" | "open" | "closing">("closed");
  const [guideTopic, setGuideTopic] = useState<GuideTopic | null>(null);
  const [toolPage, setToolPage] = useState<ToolId | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [changelogOpen, setChangelogOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const openCardRef = useRef<(id: string) => void>(() => {});
  const openHit = useCallback((id: string) => openCardRef.current(id), []);

  useLayoutEffect(() => {
    restoreTextSelect();
  }, []);

  useEffect(() => {
    setStatMode(localStorage.getItem("ek-stat-mode") === "1");
    setSearchOpen(localStorage.getItem("ek-search-open") === "1");
    const id = requestAnimationFrame(() => setStatReady(true));
    return () => cancelAnimationFrame(id);
  }, []);
  useEffect(() => {
    if (!statReady) return;
    localStorage.setItem("ek-stat-mode", statMode ? "1" : "0");
    localStorage.setItem("ek-search-open", searchOpen ? "1" : "0");
  }, [statMode, searchOpen, statReady]);

  useEffect(() => {
    if (morePhase !== "opening") return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setMorePhase((p) => (p === "opening" ? "open" : p)));
    });
    return () => {
      cancelAnimationFrame(outer);
      if (inner) cancelAnimationFrame(inner);
    };
  }, [morePhase]);

  useEffect(() => {
    if (morePhase !== "closing") return;
    const t = window.setTimeout(() => setMorePhase((p) => (p === "closing" ? "closed" : p)), 380);
    return () => window.clearTimeout(t);
  }, [morePhase]);

  const moreFilters = morePhase === "opening" || morePhase === "open";
  const filterUiReady = useRef(false);
  useEffect(() => {
    if (!statReady) return;
    if (!filterUiReady.current) {
      filterUiReady.current = true;
      return;
    }
    if (searchOpen) inputRef.current?.focus();
  }, [searchOpen, statReady]);
  function toggleStat() {
    setStatMode((on) => !on);
  }
  function toggleMoreFilters() {
    setMorePhase((p) => (p === "open" || p === "opening" ? "closing" : "opening"));
  }
  function closeMoreFilters() {
    setMorePhase((p) => (p === "closed" ? p : "closing"));
  }
  const query = useScout((s) => s.query);
  const setQuery = useScout((s) => s.setQuery);
  const selectedId = useScout((s) => s.selectedId);
  const select = useScout((s) => s.select);
  const recents = useScout((s) => s.recents);
  const selected = selectedId ? CARD_BY_ID[selectedId] : null;
  const fromPop = useRef(false);
  const lastBack = useRef(0);
  const [exitHint, setExitHint] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const releaseTimer = useRef(0);
  function hideSheetNow() {
    const el = sheetRef.current;
    if (!el) return;
    el.style.contentVisibility = "hidden";
    el.style.pointerEvents = "none";
  }
  function releaseCard() {
    window.clearTimeout(releaseTimer.current);
    releaseTimer.current = window.setTimeout(() => {
      setSheetOpen(false);
      select(null);
    }, 48);
  }
  const [browserOffline, setBrowserOffline] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  const [linkDown, setLinkDown] = useState(false);
  const offline = browserOffline || linkDown;
  const [webBrowse, setWebBrowse] = useState(() => typeof window !== "undefined" && !isStandalone());
  const [installEvent, setInstallEvent] = useState<BeforeInstall | null>(null);
  const [installHint, setInstallHint] = useState("");

  useEffect(() => {
    if (!import.meta.env.DEV || !("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.getRegistrations().then((regs) => {
      for (const reg of regs) void reg.unregister();
    });
  }, []);

  useEffect(() => {
    const sync = () => setBrowserOffline(navigator.onLine === false);
    const onMessage = (event: MessageEvent) => {
      const type = event.data?.type;
      if (type === "degraded") setLinkDown(true);
      if (type === "online" || type === "updated") setLinkDown(false);
    };
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    navigator.serviceWorker?.addEventListener("message", onMessage);
    sync();
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, []);

  useEffect(() => {
    setWebBrowse(!isStandalone());
    return subscribeInstall(setInstallEvent);
  }, []);

  async function promoteInstall() {
    if (installEvent) {
      await installEvent.prompt();
      const { outcome } = await installEvent.userChoice;
      if (outcome === "accepted") setWebBrowse(false);
      return;
    }
    const { ios, iosChrome, android } = deviceKind();
    if (iosChrome) {
      setInstallHint("iPhone 的 Chrome 無法隱藏地址欄。請用 Safari 開啟，再加到主畫面。");
      return;
    }
    if (ios) {
      setInstallHint("按底欄分享鍵，再選「加到主畫面」。");
      return;
    }
    if (android) {
      setInstallHint("Chrome 右上 ⋮ → 選「安裝應用程式」，不要選「加到主畫面」。");
      return;
    }
    setInstallHint("用 Chrome 右上 ⋮ →「安裝應用程式」。");
  }

  function pushView(next: Hist) {
    if (fromPop.current) return;
    const cur = (history.state ?? { v: "home" }) as Hist;
    if (sameHist(cur, next)) return;
    history.pushState(next, "");
  }

  function closeCard() {
    hideSheetNow();
    releaseCard();
    const cur = history.state as Hist | null;
    if (cur?.v === "card") history.back();
  }

  function applyHist(state: Hist | null) {
    const s = state ?? { v: "home" as const };
    setToolPage(s.v === "tool" ? s.id : s.v === "guide" && s.topic === "siege" ? "siege" : null);
    setAboutOpen(s.v === "about");
    setChangelogOpen(s.v === "changelog");
    if (s.v === "about" || s.v === "changelog") {
      hideSheetNow();
      releaseCard();
      return;
    }
    if (s.v === "skills") {
      setTab("skills");
      setGuideTopic(null);
      hideSheetNow();
      releaseCard();
      return;
    }
    if (s.v === "guide") {
      if (s.topic === "siege") {
        setTab("tools");
        setGuideTopic(null);
        hideSheetNow();
        releaseCard();
        return;
      }
      setTab("skills");
      setGuideTopic(s.topic);
      hideSheetNow();
      releaseCard();
      return;
    }
    if (s.v === "recents") {
      setTab("recents");
      setGuideTopic(null);
      hideSheetNow();
      releaseCard();
      return;
    }
    if (s.v === "tools" || s.v === "tool") {
      setTab("tools");
      setGuideTopic(null);
      hideSheetNow();
      releaseCard();
      return;
    }
    setTab("search");
    setGuideTopic(null);
    if (s.v === "card") {
      window.clearTimeout(releaseTimer.current);
      select(s.id);
      setSheetOpen(true);
      return;
    }
    hideSheetNow();
    releaseCard();
  }

  const applyHistRef = useRef(applyHist);
  applyHistRef.current = applyHist;

  function goTab(next: Tab) {
    if ((aboutOpen || changelogOpen) && next === tab) {
      const cur = history.state as Hist | null;
      if (cur?.v === "about" || cur?.v === "changelog") history.back();
      else {
        setAboutOpen(false);
        setChangelogOpen(false);
      }
      return;
    }
    if (next === tab) {
      if (next === "skills" && guideTopic) {
        const cur = history.state as Hist | null;
        if (cur?.v === "guide") history.back();
        else setGuideTopic(null);
        return;
      }
      if (next === "tools" && toolPage) {
        const cur = history.state as Hist | null;
        if (cur?.v === "tool") history.back();
        else setToolPage(null);
        return;
      }
      if ((next === "search" || next === "recents") && selectedId) {
        hideSheetNow();
        releaseCard();
        const cur = history.state as Hist | null;
        if (cur?.v === "card") history.back();
        else pushView(next === "recents" ? { v: "recents" } : { v: "home" });
        return;
      }
      return;
    }
    const cur = history.state as Hist | null;
    setAboutOpen(false);
    setChangelogOpen(false);
    setSheetOpen(false);
    setTab(next);
    if (next !== "skills") setGuideTopic(null);
    if (next !== "tools") setToolPage(null);
    const dest = histOf(next, null, next === "skills" ? guideTopic : null, next === "tools" ? toolPage : null);
    if (cur?.v === "card" || cur?.v === "about" || cur?.v === "changelog") {
      if (cur.v === "card") {
        hideSheetNow();
        releaseCard();
      }
      history.replaceState(dest, "");
      return;
    }
    pushView(dest);
  }

  function setToolView(next: ToolId | null) {
    if (next) {
      setToolPage(next);
      pushView({ v: "tool", id: next });
      return;
    }
    const cur = history.state as Hist | null;
    if (cur?.v === "tool") history.back();
    else {
      setToolPage(null);
      pushView({ v: "tools" });
    }
  }

  function openAbout() {
    if (changelogOpen) {
      const cur = history.state as Hist | null;
      if (cur?.v === "changelog") history.back();
      else {
        setChangelogOpen(false);
        setAboutOpen(true);
        pushView({ v: "about" });
      }
      return;
    }
    if (aboutOpen) {
      const cur = history.state as Hist | null;
      if (cur?.v === "about") history.back();
      else setAboutOpen(false);
      return;
    }
    setAboutOpen(true);
    setChangelogOpen(false);
    setSheetOpen(false);
    pushView({ v: "about" });
  }

  function openChangelog() {
    setAboutOpen(false);
    setChangelogOpen(true);
    setSheetOpen(false);
    pushView({ v: "changelog" });
  }

  function closeChangelog() {
    const cur = history.state as Hist | null;
    if (cur?.v === "changelog") history.back();
    else {
      setChangelogOpen(false);
      setAboutOpen(true);
      pushView({ v: "about" });
    }
  }

  function setGuideView(next: GuideTopic | null) {
    if (next) {
      setGuideTopic(next);
      pushView({ v: "guide", topic: next });
      return;
    }
    const cur = history.state as Hist | null;
    if (cur?.v === "guide") history.back();
    else {
      setGuideTopic(null);
      pushView({ v: "skills" });
    }
  }

  useEffect(() => {
    void Promise.resolve(useScout.persist.rehydrate());

    history.replaceState({ v: "root" } satisfies Hist, "");
    history.pushState({ v: "home" } satisfies Hist, "");

    const onPop = (event: PopStateEvent) => {
      const raw = event.state;
      const known =
        raw &&
        typeof raw === "object" &&
        "v" in raw &&
        (raw.v === "root" ||
          raw.v === "home" ||
          raw.v === "card" ||
          raw.v === "skills" ||
          raw.v === "guide" ||
          raw.v === "recents" ||
          raw.v === "tools" ||
          raw.v === "tool" ||
          raw.v === "about" ||
          raw.v === "changelog");
      if (raw != null && !known) return;
      const s = (known ? raw : { v: "root" }) as Hist;
      if (s.v === "root") {
        const now = Date.now();
        if (now - lastBack.current < 2000) {
          history.back();
          return;
        }
        lastBack.current = now;
        setExitHint(true);
        window.setTimeout(() => setExitHint(false), 2000);
        history.pushState({ v: "home" } satisfies Hist, "");
        fromPop.current = true;
        applyHistRef.current({ v: "home" });
        queueMicrotask(() => {
          fromPop.current = false;
        });
        return;
      }
      fromPop.current = true;
      applyHistRef.current(s);
      queueMicrotask(() => {
        fromPop.current = false;
      });
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
    };
  }, []);

  const durOn = durMin > DUR_LO || durMax < DUR_HI;
  const moraleOn = moraleMin > MORALE_LO || moraleMax < MORALE_HI;
  const powerOn = powerMin > STAT_LO || powerMax < STAT_HI;
  const intelOn = intelMin > STAT_LO || intelMax < STAT_HI;
  const statOn = pickPower != null || pickIntel != null;
  const layerActive = colors.length + costs.length + units.length + periods.length + skills.length + rarities.length + stratCats.length + (durOn ? 1 : 0) + (moraleOn ? 1 : 0) + (powerOn ? 1 : 0) + (intelOn ? 1 : 0) + (statOn ? 1 : 0) + (sorts.length ? 1 : 0);

  const hits = useMemo(() => {
    const q = query.trim();
    if (!q && !layerActive && !recentOn) return [];
    const recent = recentOn ? recentNewCards() : null;
    const recentIds = recent ? new Set(recent.map((card) => card.id)) : null;
    let list = q
      ? searchCards(q, recentOn ? 9999 : 200)
          .map((h) => h.card)
          .filter((card) => !recentIds || recentIds.has(card.id))
      : (recent ?? CARDS);
    if (layerActive) list = filterCards(list, { colors, periods, units, skills, skillMode, rarities, costs, stratCats, stratMode, durMin, durMax, moraleMin, moraleMax });
    if (powerOn) list = list.filter((card) => card.power >= powerMin && card.power <= powerMax);
    if (intelOn) list = list.filter((card) => card.intel >= intelMin && card.intel <= intelMax);
    if (pickPower != null) list = list.filter((card) => card.power === pickPower);
    if (pickIntel != null) list = list.filter((card) => card.intel === pickIntel);
    if (sorts.length) {
      const value = (card: Card, key: SortKey) =>
        key === "power" ? card.power : key === "intel" ? card.intel : key === "cost" ? card.cost : card.stratCost;
      list = [...list].sort((a, b) => {
        for (const rule of sorts) {
          const diff = value(a, rule.key) - value(b, rule.key);
          if (diff) return rule.dir === "asc" ? diff : -diff;
        }
        return a.no.localeCompare(b.no, "ja");
      });
    } else if (!q) {
      list = [...list].sort(compareCatalog);
    }
    return list;
  }, [query, colors, periods, units, skills, skillMode, rarities, costs, stratCats, stratMode, durMin, durMax, moraleMin, moraleMax, powerMin, powerMax, intelMin, intelMax, layerActive, pickPower, pickIntel, sorts, recentOn]);

  const recentCards = useMemo(
    () => recents.map((id) => CARD_BY_ID[id]).filter(Boolean),
    [recents],
  );

  const layerSummary = [
    colors.length ? colors.join(" ") : null,
    costs.length ? costs.map(formatCost).join("/") + " Cost" : null,
    units.length ? units.map((u) => UNIT_SHORT[u as keyof typeof UNIT_SHORT] ?? u).join(" ") : null,
    periods.length ? periods.join(" ") : null,
    skills.length ? skills.map((id) => SKILLS.find((skill) => skill.id === id)?.name).filter(Boolean).join(skillMode === "and" ? " + " : " ") : null,
    stratCats.length ? stratCats.map((cat) => translateCat(cat)).join(stratMode === "and" ? " + " : " ") : null,
    rarities.length ? rarities.join(" ") : null,
    durOn ? `${durMin}–${durMax}C` : null,
    moraleOn ? `士氣 ${moraleMin}–${moraleMax}` : null,
    powerOn ? `武力 ${powerMin}–${powerMax}` : null,
    intelOn ? `知力 ${intelMin}–${intelMax}` : null,
    statOn ? [pickPower != null ? `武力 ${pickPower}` : null, pickIntel != null ? `知力 ${pickIntel}` : null].filter(Boolean).join(" ") : null,
    sorts.length ? sorts.map((rule) => `${SORTS.find((item) => item.key === rule.key)?.label}${rule.dir === "asc" ? "▲" : "▼"}`).join(" ") : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const clearAll = () => {
    setQuery("");
    setColors([]);
    setCosts([]);
    setUnits([]);
    setPeriods([]);
    setSkills([]);
    setSkillMode("or");
    setRarities([]);
    setStratCats([]);
    setStratMode("or");
    setDurMin(DUR_LO);
    setDurMax(DUR_HI);
    setMoraleMin(MORALE_LO);
    setMoraleMax(MORALE_HI);
    setPowerMin(STAT_LO);
    setPowerMax(STAT_HI);
    setIntelMin(STAT_LO);
    setIntelMax(STAT_HI);
    setPickPower(null);
    setPickIntel(null);
    setMorePhase("closed");
    setSorts([]);
    setRecentOn(false);
    setSearchOpen(false);
    setStatMode(false);
  };

  const resultLabel = recentOn || query.trim() || layerActive
    ? `${hits.length} 筆${recentOn ? "　近期新卡" : ""}${layerSummary ? `　${layerSummary}` : ""}`
    : "未有篩選";

  function openCard(id: string) {
    select(id);
    setSheetOpen(true);
    pushView({ v: "card", id });
  }
  openCardRef.current = openCard;

  function openRandom() {
    const pool = (hits.length ? hits : CARDS).filter((card) => card.id !== selectedId);
    const list = pool.length ? pool : CARDS;
    const card = list[Math.floor(Math.random() * list.length)];
    if (!card) return;
    openCard(card.id);
  }

  const pager = useTabScroller(tab, goTab);

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-bg text-fg">
      {offline ? (
        <p className="relative z-[80] shrink-0 border-b border-red-950 bg-red-800 px-4 pt-[max(0.35rem,env(safe-area-inset-top))] pb-1.5 text-center text-xs text-white">
          已切換為離線模式
        </p>
      ) : null}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <HomeWash faded />
      <header className="relative z-10 shrink-0 border-b border-border bg-bg/60 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6 sm:pb-3 sm:pt-5">
          <div className="min-w-0">
            <p className="hidden text-xs tracking-widest text-faint sm:block">EIKETSU TAISEN</p>
            <h1 className="font-display text-xl tracking-tight text-balance sm:text-3xl">英傑大戦⚡️速查</h1>
            <p className="text-[11px] leading-tight text-faint">英傑大戰中文資料庫</p>
          </div>
          <button
            type="button"
            onClick={openAbout}
            aria-label="關於"
            aria-pressed={aboutOpen || changelogOpen}
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-full",
              aboutOpen || changelogOpen ? "bg-surface-3 text-fg" : "text-muted hover:bg-surface-2 hover:text-fg",
            )}
          >
            <Info className="size-5" />
          </button>
        </div>
        <nav className="mx-auto flex max-w-6xl gap-0 px-2 sm:gap-1 sm:px-6">
          <TabBtn id="search" tab={tab} setTab={goTab} icon={<Search className="size-4" />} label="速查" />
          <TabBtn id="recents" tab={tab} setTab={goTab} icon={<Clock className="size-4" />} label="最近" />
          <TabBtn id="tools" tab={tab} setTab={goTab} icon={<Wrench className="size-4" />} label="工具" />
          <TabBtn id="skills" tab={tab} setTab={goTab} icon={<BookOpen className="size-4" />} label="資料" />
        </nav>
      </header>

      <div className="relative z-10 mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_30rem]">
        {changelogOpen ? (
          <div className="absolute inset-0 z-40 overflow-y-auto bg-bg">
            <ChangelogPage onBack={closeChangelog} />
          </div>
        ) : aboutOpen ? (
          <div className="absolute inset-0 z-40 overflow-y-auto bg-bg">
            <AboutPage onOpenChangelog={openChangelog} />
          </div>
        ) : null}
        <section className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-border lg:border-r">
          <div ref={pager.rootRef} className="tab-pager">
          <div ref={pager.trackRef} className="tab-track">
          <div className="tab-pane">
            <div className="shrink-0 bg-bg/60 px-4 py-2.5 backdrop-blur-sm sm:px-6">
              <div className="mb-1 flex h-4 min-w-0">
                <ResultMarquee text={resultLabel} />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className={cn(
                    "flex h-8 shrink-0 items-center gap-0.5 rounded-md px-2.5 text-xs font-medium",
                    moreFilters ? "bg-faction-ko text-white" : "bg-[#3a322c] text-[#d4cec4]",
                  )}
                  onClick={toggleMoreFilters}
                  aria-expanded={moreFilters}
                  aria-pressed={moreFilters}
                >
                  進階篩選
                  {periods.length + skills.length + rarities.length + stratCats.length + (durOn ? 1 : 0) + (moraleOn ? 1 : 0) + (powerOn ? 1 : 0) + (intelOn ? 1 : 0) + (sorts.length ? 1 : 0) ? (
                    <span className="tabular-nums">{periods.length + skills.length + rarities.length + stratCats.length + (durOn ? 1 : 0) + (moraleOn ? 1 : 0) + (powerOn ? 1 : 0) + (intelOn ? 1 : 0) + (sorts.length ? 1 : 0)}</span>
                  ) : null}
                  {moreFilters ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                </button>
                <button
                  type="button"
                  aria-pressed={recentOn}
                  onClick={() => setRecentOn((on) => !on)}
                  className={cn(
                    "flex h-8 shrink-0 items-center rounded-md px-2.5 text-xs font-medium",
                    recentOn ? "bg-faction-ko text-white" : "bg-[#3a322c] text-[#d4cec4]",
                  )}
                >
                  近期新卡
                </button>
                <button
                  type="button"
                  aria-pressed={statMode}
                  aria-label={statMode ? "切換到成本和兵種" : "切換到武力知力"}
                  onClick={toggleStat}
                  className={cn(
                    "flex h-8 shrink-0 items-center rounded-md px-2.5 text-xs font-medium",
                    statMode ? "bg-faction-ko text-white" : "bg-[#3a322c] text-[#d4cec4]",
                  )}
                >
                  武知
                </button>
                <button
                  type="button"
                  aria-pressed={searchOpen}
                  aria-label={searchOpen ? "關閉搜索" : "打開搜索"}
                  onClick={() => setSearchOpen((on) => !on)}
                  className={cn(
                    "flex h-8 shrink-0 items-center rounded-md px-2.5 text-xs font-medium",
                    searchOpen ? "bg-faction-ko text-white" : "bg-[#3a322c] text-[#d4cec4]",
                  )}
                >
                  搜索
                </button>
                <div className="min-w-0 flex-1" />
                <button
                  type="button"
                  className="flex h-8 shrink-0 items-center rounded-md bg-faction-hi px-2.5 text-xs font-medium text-white"
                  onClick={clearAll}
                >
                  重設
                </button>
              </div>
              {searchOpen ? (
                <div className="relative mt-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
                  <Input
                    ref={inputRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        inputRef.current?.blur();
                      }
                    }}
                    type="search"
                    enterKeyHint="search"
                    inputMode="search"
                    placeholder="織田信長、蒼173、指揮…"
                    className="h-9 pl-9 pr-9 text-sm [&::-webkit-search-cancel-button]:hidden"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    aria-label="搜尋武將"
                    suppressHydrationWarning
                  />
                  {query ? (
                    <button
                      type="button"
                      className="absolute right-1 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center text-muted"
                      onClick={() => {
                        setQuery("");
                        inputRef.current?.focus();
                      }}
                      aria-label="清除"
                    >
                      <X className="size-4" />
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="shrink-0 border-b border-border bg-bg/60 px-4 pb-2.5 sm:px-6">
              <div className="flex flex-col gap-1">
                <ChipGrid
                  cols="grid-cols-7"
                  items={COLORS.map((c) => ({
                    key: c,
                    label: c,
                    active: colors.includes(c),
                    className: cn(COLOR_BAR[c], "text-fg ring-2 ring-inset ring-fg"),
                    idleClassName: cn(COLOR_BAR[c], "text-fg opacity-75"),
                    toggle: () => toggle(colors, c, setColors),
                  }))}
                />
                <div className="grid">
                  <div className={cn("col-start-1 row-start-1 flex flex-col gap-1", statMode && "invisible")} aria-hidden={statMode} inert={statMode}>
                    <ChipGrid
                      cols="grid-cols-7"
                      items={COSTS.map((c) => ({
                        key: String(c),
                        label: <CostPips cost={c} small stacked />,
                        active: costs.includes(c),
                        className: "bg-surface-2 text-fg ring-2 ring-inset ring-fg",
                        idleClassName: "bg-surface-2",
                        ariaLabel: `${formatCost(c)} Cost`,
                        toggle: () => toggle(costs, c, setCosts),
                      }))}
                    />
                    <ChipGrid
                      cols="grid-cols-5"
                      items={UNITS.map((u) => ({
                        key: u,
                        label: <UnitIcon unit={u} className="size-6" />,
                        active: units.includes(u),
                        ariaLabel: u,
                        toggle: () => toggle(units, u, setUnits),
                      }))}
                    />
                  </div>
                  <div className={cn("col-start-1 row-start-1 grid h-full grid-cols-2 gap-3", !statMode && "invisible")} aria-hidden={!statMode} inert={!statMode}>
                    <StatPick label="武力" tone="power" value={pickPower} onChange={setPickPower} />
                    <StatPick label="知力" tone="intel" value={pickIntel} onChange={setPickIntel} />
                  </div>
                </div>
              </div>
            </div>

            <div className="relative min-h-0 flex-1">
              {!query.trim() && !layerActive && !recentOn ? (
                <div className="px-6 pt-10 text-center">
                  <p className="text-sm leading-relaxed text-pretty text-muted">
                    可使用篩選查找武將。按「武知」可切換武力知力篩選。
                  </p>
                  <div className="mt-5 flex flex-col items-center">
                    <div className="flex items-center justify-center gap-3">
                      <button
                        type="button"
                        className="inline-flex h-10 items-center gap-1.5 rounded-md bg-surface-2 px-4 text-sm text-fg"
                        onClick={openRandom}
                        aria-label="隨機一張卡"
                      >
                        <Dices className="size-4" />
                        隨機一張
                      </button>
                    </div>
                    {webBrowse ? (
                      <>
                        <button
                          type="button"
                          className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-md border border-dashed border-faint px-4 text-sm text-muted"
                          onClick={() => void promoteInstall()}
                        >
                          <Download className="size-4" />
                          安裝到手機以離線瀏覽
                        </button>
                        {installHint ? (
                          <p className="mt-2 max-w-xs text-xs leading-relaxed text-pretty text-muted">{installHint}</p>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                </div>
              ) : !hits.length ? (
                <ul className="h-full overflow-y-auto overscroll-contain px-2 py-2 sm:px-4">
                  <li className="px-3 py-16 text-center text-sm text-muted">找不到。請改篩選或卡號（蒼173）。</li>
                </ul>
              ) : (
                <VirtualCardList cards={hits} selectedId={selectedId} onOpen={openHit} />
              )}
            </div>
            {morePhase !== "closed" ? (
              <div className={cn("more-sheet absolute inset-0 z-20 flex flex-col border-t-2 border-faction-ko bg-[#241910]", morePhase === "open" && "is-open")}>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-2 sm:px-6">
                  <div className="flex flex-col gap-1 pb-2">
                    <FilterRule label="排序" />
                    <ChipGrid
                      cols="grid-cols-4"
                      items={SORTS.map((item) => {
                        const rule = sorts.find((entry) => entry.key === item.key);
                        const order = sorts.findIndex((entry) => entry.key === item.key);
                        return {
                          key: item.key,
                          label: rule ? `${order + 1}${item.label}${rule.dir === "asc" ? "▲" : "▼"}` : item.label,
                          active: Boolean(rule),
                          idleClassName: "bg-[#3a2c22] text-muted",
                          toggle: () =>
                            setSorts((current) => {
                              const index = current.findIndex((entry) => entry.key === item.key);
                              if (index < 0) return [...current, { key: item.key, dir: "asc" }];
                              const next = [...current];
                              next[index] = { ...next[index], dir: next[index].dir === "asc" ? "desc" : "asc" };
                              return next;
                            }),
                        };
                      })}
                    />
                    <StatBounds
                      powerMin={powerMin}
                      powerMax={powerMax}
                      intelMin={intelMin}
                      intelMax={intelMax}
                      onPower={(lo, hi) => {
                        setPowerMin(lo);
                        setPowerMax(hi);
                      }}
                      onIntel={(lo, hi) => {
                        setIntelMin(lo);
                        setIntelMax(hi);
                      }}
                    />
                    <div className="grid grid-cols-2 gap-3 pt-1.5">
                      <DurationRange
                        min={durMin}
                        max={durMax}
                        onChange={(lo, hi) => {
                          setDurMin(lo);
                          setDurMax(hi);
                        }}
                      />
                      <MoraleRange
                        min={moraleMin}
                        max={moraleMax}
                        onChange={(lo, hi) => {
                          setMoraleMin(lo);
                          setMoraleMax(hi);
                        }}
                      />
                    </div>
                    <p className="text-[11px] text-faint">只算本計時長。只有短計的當作 0C。</p>
                    <FilterRule label="時代" />
                    <ChipGrid
                      cols="grid-cols-5"
                      items={PERIODS.map((p) => ({
                        key: p,
                        label: p,
                        active: periods.includes(p),
                        idleClassName: "bg-[#3a2c22] text-muted",
                        toggle: () => toggle(periods, p, setPeriods),
                      }))}
                    />
                    <FilterRule label="特技" extra={<MatchToggle value={skillMode} onChange={setSkillMode} />} />
                    <ChipGrid
                      cols="grid-cols-7"
                      items={SKILLS.map((s) => ({
                        key: String(s.id),
                        label: s.short,
                        active: skills.includes(s.id),
                        ariaLabel: s.name,
                        className: "border border-black bg-black text-cost",
                        idleClassName: "border border-black bg-cost text-black",
                        toggle: () => toggle(skills, s.id, setSkills),
                      }))}
                    />
                    <FilterRule label="計略類型" extra={<MatchToggle value={stratMode} onChange={setStratMode} />} />
                    <ChipGrid
                      cols="grid-cols-5"
                      items={STRAT_CATS.map((cat) => ({
                        key: cat,
                        label: translateCat(cat),
                        active: stratCats.includes(cat),
                        ariaLabel: `計略 ${translateCat(cat)}`,
                        idleClassName: "bg-[#3a2c22] text-muted",
                        toggle: () => toggle(stratCats, cat, setStratCats),
                      }))}
                    />
                    <FilterRule label="稀有" />
                    <ChipGrid
                      cols="grid-cols-4"
                      items={RARITIES.map((r) => ({
                        key: r,
                        label: r,
                        active: rarities.includes(r),
                        className: RARITY_CHIP[r].active,
                        idleClassName: RARITY_CHIP[r].idle,
                        toggle: () => toggle(rarities, r, setRarities),
                      }))}
                    />
                  </div>
                </div>
                <div className="border-t border-faction-ko/40 px-4 py-2 sm:px-6">
                  <button
                    type="button"
                    className="flex h-10 w-full items-center justify-center rounded-md bg-faction-ko text-sm font-medium text-white"
                    onClick={closeMoreFilters}
                  >
                    完成
                  </button>
                </div>
              </div>
            ) : null}
            </div>
          </div>
          <div className="tab-pane">
            <p className="shrink-0 px-4 pt-3 pb-1 text-xs tabular-nums text-faint sm:px-6">
              {recents.length ? `最近 ${recents.length} 張` : "最近查看"}
            </p>
            <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2 sm:px-4">
              {recentCards.length ? (
                recentCards.map((card) => (
                  <li key={card.id}>
                    <CardHitRow card={card} active={card.id === selectedId} onOpen={openHit} />
                  </li>
                ))
              ) : (
                <li className="px-3 py-16 text-center text-sm text-muted">尚未查看武將。在速查開啟過即會顯示於此。</li>
              )}
            </ul>
          </div>
          <div className="tab-pane">
            <ToolsPage page={toolPage} onPage={setToolView} onBrowse={() => goTab("search")} onOpenCard={openCard} />
          </div>
          <div className="tab-pane">
            <GuidePage topic={guideTopic} onTopic={setGuideView} />
          </div>
          </div>
          </div>
        </section>

        <aside className={cn("relative hidden min-h-0 overflow-hidden lg:flex lg:flex-col", selected && "card-frame", selected && `card-frame-${selected.rarity.toLowerCase()}`)}>
          <div className={cn("relative min-h-0 flex-1 overflow-hidden", selected && "card-frame-body bg-bg")}>
          {selected ? <CardThemeBackdrop card={selected} /> : null}
          <div className="relative z-10 h-full overflow-y-auto p-5">
            {selected ? (
              <StableCardDetail card={selected} />
            ) : (
              <p className="text-sm leading-relaxed text-pretty text-muted">
                選擇一張武將，即可查看計略時長與效果值。
              </p>
            )}
          </div>
          </div>
        </aside>
      </div>

      {exitHint ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-[70] flex justify-center px-4">
          <p className="rounded-full bg-black/85 px-4 py-2 text-sm text-fg shadow-[var(--shadow-border)]">再按一次關閉程式</p>
        </div>
      ) : null}
      <DeckToast />

      {sheetOpen && selected && (tab === "search" || tab === "recents" || tab === "tools") ? (
        <div ref={sheetRef} className={cn("card-frame absolute inset-0 z-50 flex min-h-0 flex-col lg:hidden", `card-frame-${selected.rarity.toLowerCase()}`)}>
          <div className="card-frame-body relative flex min-h-0 flex-1 flex-col overflow-hidden bg-bg">
          <CardThemeBackdrop card={selected} />
          <button
            type="button"
            onClick={closeCard}
            className="absolute right-0 top-[env(safe-area-inset-top)] z-20 flex size-16 items-start justify-end pt-0.5 pr-0.5 text-[#8a847c]"
            aria-label="關閉"
          >
            <X className="size-5" />
          </button>
          <div className="relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-[max(3rem,calc(env(safe-area-inset-top)+2.5rem))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <StableCardDetail card={selected} />
          </div>
          </div>
        </div>
      ) : null}
      </div>
    </div>
  );
}

const paneScroll = new WeakMap<HTMLElement, [HTMLElement, number, number][]>();

function rememberScroll(pane: HTMLElement) {
  const saved: [HTMLElement, number, number][] = [];
  const walk = (el: HTMLElement) => {
    if (el.scrollTop || el.scrollLeft) saved.push([el, el.scrollTop, el.scrollLeft]);
    if (el !== pane && el.classList.contains("list-row")) return;
    for (const child of el.children) {
      if (child instanceof HTMLElement) walk(child);
    }
  };
  walk(pane);
  paneScroll.set(pane, saved);
}

function restoreScroll(pane: HTMLElement) {
  const saved = paneScroll.get(pane);
  if (!saved) return;
  for (const [el, top, left] of saved) {
    if (!el.isConnected) continue;
    if (top) el.scrollTop = top;
    if (left) el.scrollLeft = left;
  }
}

/** Keep off-screen tab panes mounted, but skip their layout and paint. */
function showPanes(track: HTMLElement, keep: number[]) {
  const visible = new Set(keep);
  const panes = track.children;
  for (let i = 0; i < panes.length; i++) {
    const pane = panes[i];
    if (!(pane instanceof HTMLElement)) continue;
    const want = visible.has(i);
    const culled = pane.hasAttribute("data-cull");
    if (!want && !culled) {
      rememberScroll(pane);
      pane.setAttribute("data-cull", "");
    } else if (want && culled) {
      pane.removeAttribute("data-cull");
      restoreScroll(pane);
    }
  }
}

function useTabScroller(tab: Tab, goTab: (next: Tab) => void) {
  const rootRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const tabRef = useRef(tab);
  const goRef = useRef(goTab);
  const skipScroll = useRef(false);
  const busy = useRef(false);
  const shownRef = useRef<number[]>([0]);
  tabRef.current = tab;
  goRef.current = goTab;

  function place(x: number, animate: boolean) {
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = animate ? "transform 260ms cubic-bezier(0.22, 1, 0.36, 1)" : "none";
    track.style.transform = `translate3d(${x}px,0,0)`;
  }

  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const next = Math.max(0, TABS.indexOf(tab));
    showPanes(track, [...new Set([...shownRef.current, next])]);
  }, [tab]);

  useEffect(() => {
    const track = trackRef.current;
    const root = rootRef.current;
    if (!track || !root) return;
    if (skipScroll.current) {
      skipScroll.current = false;
      return;
    }
    const x = -TABS.indexOf(tab) * (root.clientWidth || 1);
    busy.current = true;
    place(x, true);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      busy.current = false;
      const next = Math.max(0, TABS.indexOf(tabRef.current));
      shownRef.current = [next];
      showPanes(track, [next]);
    };
    track.addEventListener("transitionend", finish);
    const timer = window.setTimeout(finish, 320);
    return () => {
      track.removeEventListener("transitionend", finish);
      window.clearTimeout(timer);
    };
  }, [tab]);

  useEffect(() => {
    const root = rootRef.current;
    const track = trackRef.current;
    if (!root || !track) return;
    let axis: "h" | "v" | null = null;
    let x0 = 0;
    let y0 = 0;
    let base = 0;
    let w = 1;
    let t0 = 0;
    let dx = 0;
    let snapTimer = 0;
    let blockClick = false;

    const settleTo = (i: number) => {
      busy.current = true;
      window.clearTimeout(snapTimer);
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        busy.current = false;
        shownRef.current = [i];
        showPanes(track, [i]);
        const next = TABS[i];
        if (next && next !== tabRef.current) {
          skipScroll.current = true;
          goRef.current(next);
        }
      };
      const onEnd = (e: TransitionEvent) => {
        if (e.target !== track || e.propertyName !== "transform") return;
        track.removeEventListener("transitionend", onEnd);
        finish();
      };
      track.addEventListener("transitionend", onEnd);
      snapTimer = window.setTimeout(() => {
        track.removeEventListener("transitionend", onEnd);
        finish();
      }, 320);
      place(-i * w, true);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [data-no-swipe]")) {
        axis = "v";
        return;
      }
      const t = e.touches[0];
      if (!t) return;
      x0 = t.clientX;
      y0 = t.clientY;
      t0 = performance.now();
      w = root.clientWidth || 1;
      base = -Math.max(0, TABS.indexOf(tabRef.current)) * w;
      dx = 0;
      axis = null;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1 || axis === "v") return;
      const t = e.touches[0];
      if (!t) return;
      dx = t.clientX - x0;
      const dy = t.clientY - y0;
      if (axis == null) {
        if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
        axis = Math.abs(dx) > Math.abs(dy) ? "h" : "v";
        if (axis === "v") return;
        blockClick = true;
        busy.current = true;
        track.style.transition = "none";
        const i0 = Math.max(0, TABS.indexOf(tabRef.current));
        const near = [i0 - 1, i0, i0 + 1];
        shownRef.current = near;
        showPanes(track, near);
      }
      if (axis !== "h") return;
      e.preventDefault();
      const min = -(TABS.length - 1) * w;
      let x = base + dx;
      if (x > 0) x *= 0.28;
      else if (x < min) x = min + (x - min) * 0.28;
      track.style.transform = `translate3d(${x}px,0,0)`;
    };

    const onTouchEnd = () => {
      if (axis === "h") {
        const i0 = Math.max(0, TABS.indexOf(tabRef.current));
        const dist = Math.abs(dx);
        const dt = Math.max(16, performance.now() - t0);
        const speed = dist / dt;
        const commit = dist >= Math.max(72, w * 0.22) || (dist >= 48 && speed >= 0.5);
        let i = i0;
        if (commit) {
          if (dx < -8) i = Math.min(TABS.length - 1, i0 + 1);
          else if (dx > 8) i = Math.max(0, i0 - 1);
        }
        settleTo(i);
      }
      axis = null;
    };

    const onClick = (e: MouseEvent) => {
      if (!blockClick) return;
      blockClick = false;
      e.preventDefault();
      e.stopPropagation();
    };

    root.addEventListener("touchstart", onTouchStart, { passive: true });
    root.addEventListener("touchmove", onTouchMove, { passive: false, capture: true });
    root.addEventListener("touchend", onTouchEnd);
    root.addEventListener("touchcancel", onTouchEnd);
    root.addEventListener("click", onClick, true);
    const ro = new ResizeObserver(() => {
      if (busy.current || axis === "h") return;
      w = root.clientWidth || 1;
      place(-Math.max(0, TABS.indexOf(tabRef.current)) * w, false);
    });
    ro.observe(root);
    return () => {
      root.removeEventListener("touchstart", onTouchStart);
      root.removeEventListener("touchmove", onTouchMove, true);
      root.removeEventListener("touchend", onTouchEnd);
      root.removeEventListener("touchcancel", onTouchEnd);
      root.removeEventListener("click", onClick, true);
      ro.disconnect();
      window.clearTimeout(snapTimer);
    };
  }, []);

  return { rootRef, trackRef };
}

function DeckToast() {
  const note = useScout((s) => s.deckNote);
  const clearDeckNote = useScout((s) => s.clearDeckNote);
  useEffect(() => {
    if (!note) return;
    const key = note.key;
    const timer = window.setTimeout(() => clearDeckNote(key), 2800);
    return () => window.clearTimeout(timer);
  }, [note, clearDeckNote]);
  if (!note) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[65] flex justify-center px-4">
      <p
        role="status"
        className={cn(
          "max-w-sm rounded-full px-4 py-2 text-center text-sm shadow-lg",
          note.tone === "warn" ? "bg-red-800 text-white" : "bg-[#2a241c] text-[#f6e7c1] ring-1 ring-[#c6a15a]/60",
        )}
      >
        {note.text}
      </p>
    </div>
  );
}

function ToolsDeckBadge() {
  const count = useScout((s) => s.deck.length);
  return (
    <span className="absolute top-0.5 right-0.5">
      <DeckCountBadge count={count} />
    </span>
  );
}

function TabBtn({
  id,
  tab,
  setTab,
  icon,
  label,
}: {
  id: Tab;
  tab: Tab;
  setTab: (t: Tab) => void;
  icon: ReactNode;
  label: string;
}) {
  const active = tab === id;
  return (
    <button
      type="button"
      onClick={() => setTab(id)}
      className={cn(
        "tab-btn relative flex h-10 min-w-0 flex-1 items-center justify-center gap-1.5 border-b-2 px-1.5 text-sm sm:h-11 sm:flex-none sm:px-3",
        active ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg",
      )}
    >
      {icon}
      {label}
      {id === "tools" ? <ToolsDeckBadge /> : null}
    </button>
  );
}

function toggle<T>(list: T[], value: T, set: (next: T[]) => void) {
  set(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
}

function StatPick({
  label,
  tone,
  value,
  onChange,
}: {
  label: string;
  tone: "power" | "intel";
  value: number | null;
  onChange: (next: number | null) => void;
}) {
  const power = tone === "power";
  return (
    <div className={cn("flex h-full min-h-0 flex-col rounded-md px-1.5 py-1.5", power ? "bg-[#3a1818]/80 ring-1 ring-[#b41e22]/40" : "bg-[#152038]/80 ring-1 ring-[#1e3c8a]/55")}>
      <div className="grid min-h-0 flex-1 grid-cols-4 grid-rows-3 gap-1">
        {Array.from({ length: 12 }, (_, index) => {
          const n = index + 1;
          const on = value === n;
          return (
            <button
              key={n}
              type="button"
              aria-label={`${label}${n}`}
              aria-pressed={on}
              onClick={() => onChange(on ? null : n)}
              className={cn(
                "flex h-full min-h-0 items-center justify-center rounded-sm text-sm tabular-nums",
                on
                  ? power
                    ? "bg-faction-hi text-white"
                    : "bg-faction-ao text-white"
                  : power
                    ? "bg-[#2a1212] text-[#c9a3a3]"
                    : "bg-[#121a2e] text-[#a9b8d4]",
              )}
            >
              {n}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function StatBounds({
  powerMin,
  powerMax,
  intelMin,
  intelMax,
  onPower,
  onIntel,
}: {
  powerMin: number;
  powerMax: number;
  intelMin: number;
  intelMax: number;
  onPower: (min: number, max: number) => void;
  onIntel: (min: number, max: number) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 pt-1.5">
      <StatBound label="武力範圍" min={powerMin} max={powerMax} onChange={onPower} />
      <StatBound label="知力範圍" min={intelMin} max={intelMax} onChange={onIntel} />
    </div>
  );
}

function StatBound({
  label,
  min,
  max,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  onChange: (min: number, max: number) => void;
}) {
  const nums = Array.from({ length: STAT_HI - STAT_LO + 1 }, (_, index) => STAT_LO + index);
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2">
        <span className="shrink-0 text-xs text-faint">{label}</span>
        <span className="h-px min-w-4 flex-1 bg-border" aria-hidden />
      </div>
      <div className="flex items-center gap-1">
        <select
          aria-label={`${label}下限`}
          value={min}
          onChange={(event) => {
            const next = Number(event.target.value);
            onChange(next, Math.max(next, max));
          }}
          className="plain-press h-8 min-w-0 flex-1 rounded-md bg-surface-2 px-1 text-center text-sm tabular-nums text-fg"
        >
          {nums.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <span className="shrink-0 text-xs text-faint">至</span>
        <select
          aria-label={`${label}上限`}
          value={max}
          onChange={(event) => {
            const next = Number(event.target.value);
            onChange(Math.min(min, next), next);
          }}
          className="plain-press h-8 min-w-0 flex-1 rounded-md bg-surface-2 px-1 text-center text-sm tabular-nums text-fg"
        >
          {nums.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function ResultMarquee({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLSpanElement>(null);
  const [run, setRun] = useState(false);
  useLayoutEffect(() => {
    const outer = box.current;
    const inner = measure.current;
    if (!outer || !inner) return;
    const tick = () => setRun(inner.scrollWidth > outer.clientWidth + 2);
    tick();
    const observer = new ResizeObserver(tick);
    observer.observe(outer);
    return () => observer.disconnect();
  }, [text]);
  const seconds = Math.max(8, Math.round(text.length * 0.35));
  return (
    <div ref={box} className="relative min-w-0 flex-1 overflow-hidden">
      <span ref={measure} className="pointer-events-none absolute text-xs whitespace-nowrap opacity-0" aria-hidden>
        {text}
      </span>
      {run ? (
        <div className="result-marquee flex w-max" style={{ animationDuration: `${seconds}s` }}>
          <span className="pr-10 text-xs tabular-nums whitespace-nowrap text-faint">{text}</span>
          <span className="pr-10 text-xs tabular-nums whitespace-nowrap text-faint" aria-hidden>
            {text}
          </span>
        </div>
      ) : (
        <p className="truncate text-xs tabular-nums whitespace-nowrap text-faint">{text}</p>
      )}
    </div>
  );
}

function DurationRange({
  min,
  max,
  onChange,
}: {
  min: number;
  max: number;
  onChange: (min: number, max: number) => void;
}) {
  const [lo, setLo] = useState(String(min));
  const [hi, setHi] = useState(String(max));
  useEffect(() => setLo(String(min)), [min]);
  useEffect(() => setHi(String(max)), [max]);
  const edit = (raw: string, which: "min" | "max") => {
    const digits = raw.replace(/\D/g, "").slice(0, 2);
    if (which === "min") setLo(digits);
    else setHi(digits);
    if (digits === "") return;
    const value = Math.min(DUR_HI, Math.max(DUR_LO, Number(digits)));
    if (which === "min") onChange(Math.min(value, max), max);
    else onChange(min, Math.max(value, min));
  };
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2">
        <span className="shrink-0 text-xs text-faint">計略時長</span>
        <span className="h-px min-w-4 flex-1 bg-border" aria-hidden />
      </div>
      <div className="flex items-center gap-1">
        <input
          type="text"
          inputMode="numeric"
          aria-label="最短時長"
          value={lo}
          onChange={(event) => edit(event.target.value, "min")}
          onBlur={() => setLo(String(min))}
          className="plain-press h-8 min-w-0 flex-1 rounded-md bg-surface-2 px-1 text-center text-sm tabular-nums text-fg"
        />
        <span className="shrink-0 text-xs text-faint">至</span>
        <input
          type="text"
          inputMode="numeric"
          aria-label="最長時長"
          value={hi}
          onChange={(event) => edit(event.target.value, "max")}
          onBlur={() => setHi(String(max))}
          className="plain-press h-8 min-w-0 flex-1 rounded-md bg-surface-2 px-1 text-center text-sm tabular-nums text-fg"
        />
      </div>
    </div>
  );
}

function MoraleRange({
  min,
  max,
  onChange,
}: {
  min: number;
  max: number;
  onChange: (min: number, max: number) => void;
}) {
  const nums = Array.from({ length: MORALE_HI - MORALE_LO + 1 }, (_, index) => MORALE_LO + index);
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-2">
        <span className="shrink-0 text-xs text-faint">計略士氣</span>
        <span className="h-px min-w-4 flex-1 bg-border" aria-hidden />
      </div>
      <div className="flex items-center gap-1">
        <select
          aria-label="最低士氣"
          value={min}
          onChange={(event) => {
            const next = Number(event.target.value);
            onChange(next, Math.max(next, max));
          }}
          className="plain-press h-8 min-w-0 flex-1 rounded-md bg-surface-2 px-1 text-center text-sm tabular-nums text-fg"
        >
          {nums.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <span className="shrink-0 text-xs text-faint">至</span>
        <select
          aria-label="最高士氣"
          value={max}
          onChange={(event) => {
            const next = Number(event.target.value);
            onChange(Math.min(min, next), next);
          }}
          className="plain-press h-8 min-w-0 flex-1 rounded-md bg-surface-2 px-1 text-center text-sm tabular-nums text-fg"
        >
          {nums.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function FilterRule({ label, extra }: { label: string; extra?: ReactNode }) {
  return (
    <div className="flex items-center gap-2 pt-1.5 first:pt-0">
      <span className="shrink-0 text-xs text-faint">{label}</span>
      {extra}
      <span className="h-px min-w-4 flex-1 bg-border" aria-hidden />
    </div>
  );
}

function MatchToggle({ value, onChange }: { value: "or" | "and"; onChange: (next: "or" | "and") => void }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      {(["or", "and"] as const).map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={value === mode}
          onClick={() => onChange(mode)}
          className={cn(
            "flex h-6 items-center rounded-md px-2 text-[11px] font-medium",
            value === mode ? "bg-faction-ko text-white" : "bg-[#3a322c] text-[#d4cec4]",
          )}
        >
          {mode}
        </button>
      ))}
    </span>
  );
}

function ChipGrid({
  items,
  cols,
}: {
  cols: string;
  items: {
    key: string;
    label: ReactNode;
    active: boolean;
    toggle: () => void;
    className?: string;
    idleClassName?: string;
    ariaLabel?: string;
  }[];
}) {
  return (
    <div className={cn("grid gap-1", cols)}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={item.toggle}
          aria-label={item.ariaLabel}
          className={cn(
            "flex h-9 w-full items-center justify-center overflow-hidden rounded-sm px-0.5 text-center text-xs leading-none whitespace-nowrap",
            item.active ? (item.className ?? "bg-accent text-accent-fg") : (item.idleClassName ?? "bg-surface-2 text-muted"),
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
