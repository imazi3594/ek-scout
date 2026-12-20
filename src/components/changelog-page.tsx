import { ChevronLeft } from "lucide-react";
import { CHANGELOG, type ChangelogEntry } from "@/data/changelog";

const CARD_DATA_TITLE = "修改部份卡片資料";

/** 更新日誌畫面：「修改部份卡片資料」只顯示最近一次。新功能、新武將及其他更新全部保留。資料檔仍保留歷史。 */
function visibleChangelog(entries: ChangelogEntry[]): ChangelogEntry[] {
  let latestCardDataDate = "";
  for (const entry of entries) {
    if (entry.title === CARD_DATA_TITLE && entry.date > latestCardDataDate) {
      latestCardDataDate = entry.date;
    }
  }
  let keptLatestCardData = false;
  return entries.filter((entry) => {
    if (entry.title !== CARD_DATA_TITLE) return true;
    if (keptLatestCardData || entry.date !== latestCardDataDate) return false;
    keptLatestCardData = true;
    return true;
  });
}

export function ChangelogPage({ onBack }: { onBack: () => void }) {
  const entries = visibleChangelog(CHANGELOG);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-6 sm:px-6">
      <div className="mb-4 flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex h-8 items-center gap-1 rounded-md bg-surface-2 px-2.5 text-xs text-fg"
        >
          <ChevronLeft className="size-3.5" />
          返回關於
        </button>
      </div>

      <h2 className="font-display text-2xl tracking-tight">更新日誌</h2>

      <ol className="mt-6 flex flex-col gap-3">
        {entries.map((entry) => (
          <li
            key={`${entry.date}-${entry.title}`}
            className="rounded-lg border border-white/10 bg-black/35 px-3.5 py-3.5"
          >
            <p className="text-xs tabular-nums text-faint">{entry.date.replaceAll("-", "/")}</p>
            <p className="mt-1.5 text-sm font-semibold text-fg">{entry.title}</p>
            {entry.features?.length ? (
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
                {entry.features.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
            {entry.cards?.length ? (
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-muted">
                {entry.cards.map((card) => (
                  <li key={card}>{card}</li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
