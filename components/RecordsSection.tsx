"use client";
import { useCallback, useEffect, useState } from "react";
import { Flame, RefreshCw, Snowflake } from "lucide-react";
import type { Dict, Lang } from "@/lib/i18n";
import type { RecordsData } from "@/lib/records";

const LOCALE: Record<Lang, string> = { ar: "ar-MA", fr: "fr-FR", en: "en-GB" };

/**
 * Recorded 24 h temperature extremes (real SYNOP stations via OGIMET),
 * styled like Oscar's reference poster: title + date, top-4 highlighted
 * cards, then the full ranked list. Data auto-updates server-side hourly;
 * the client also refetches every 30 minutes while the page stays open.
 */
export function RecordsSection({ lang, t, full = false }: { lang: Lang; t: Dict; full?: boolean }) {
  const [data, setData] = useState<RecordsData | null>(null);
  const [err, setErr] = useState(false);
  const [mode, setMode] = useState<"min" | "max">("min");

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/records");
      if (!r.ok) throw new Error(String(r.status));
      setData(await r.json());
      setErr(false);
    } catch { setErr(true); }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 30 * 60_000);
    return () => clearInterval(id);
  }, [load]);

  const rows = data ? (mode === "min" ? data.minima : data.maxima) : [];
  const top4 = rows.slice(0, 4);
  const rest = rows.slice(4);
  const name = (r: (typeof rows)[number]) => (lang === "ar" ? r.ar : r.station);
  const Icon = mode === "min" ? Snowflake : Flame;
  const accent = mode === "min" ? "text-sky-300" : "text-orange-300";
  const pill = mode === "min" ? "bg-sky-200 text-sky-950" : "bg-orange-200 text-orange-950";

  const dateLabel = data
    ? new Intl.DateTimeFormat(LOCALE[lang], {
        weekday: "long", day: "numeric", month: "long", year: "numeric",
        timeZone: "Africa/Casablanca",
      }).format(new Date(data.periodEnd))
    : "";
  const endTime = data
    ? new Intl.DateTimeFormat(LOCALE[lang], {
        hour: "2-digit", minute: "2-digit", timeZone: "Africa/Casablanca",
      }).format(new Date(data.periodEnd))
    : "";

  return (
    <section id="records" aria-label={mode === "min" ? t.recTitleMin : t.recTitleMax}
      className="glass rise relative overflow-hidden p-5 sm:p-7"
      style={{ background: "linear-gradient(180deg, rgba(8,47,92,.85), rgba(4,24,54,.92))" }}>
      <Icon aria-hidden className={`pointer-events-none absolute -top-6 end-4 opacity-10 ${accent}`} size={150} />
      <div className="relative">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="max-w-xl text-xl font-bold leading-snug text-white sm:text-2xl">
              {mode === "min" ? t.recTitleMin : t.recTitleMax}
            </h2>
            {data && (
              <span className="mt-2 inline-block rounded-full bg-sky-400/25 px-4 py-1 text-sm font-semibold text-sky-100">
                {dateLabel}
              </span>
            )}
          </div>
          <div className="flex gap-2" role="group" aria-label={`${t.recMin} / ${t.recMax}`}>
            <button type="button" onClick={() => setMode("min")} aria-pressed={mode === "min"}
              className="chip flex items-center gap-1.5 px-4 py-2 text-sm font-semibold" data-on={mode === "min"}>
              <Snowflake size={15} />{t.recMin}
            </button>
            <button type="button" onClick={() => setMode("max")} aria-pressed={mode === "max"}
              className="chip flex items-center gap-1.5 px-4 py-2 text-sm font-semibold" data-on={mode === "max"}>
              <Flame size={15} />{t.recMax}
            </button>
          </div>
        </div>

        {!data && !err && <div className="skeleton mt-6 h-72" role="status" aria-label={t.loading} />}
        {!data && err && (
          <div className="mt-6 flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-sm text-white/70" role="alert">{t.recErr}</p>
            <button type="button" onClick={load} className="chip flex items-center gap-2 px-5 py-2 text-sm">
              <RefreshCw size={14} />{t.retry}
            </button>
          </div>
        )}

        {data && (
          <>
            <h3 className="mt-6 flex items-center justify-center gap-2 text-center text-lg font-bold text-white">
              <Icon size={18} className={accent} />
              {mode === "min" ? t.recColdest4 : t.recWarmest4}
              <Icon size={18} className={accent} />
            </h3>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {top4.map((r) => (
                <div key={r.station} className="flex items-center gap-3 rounded-2xl border border-sky-200/25 bg-white/[.07] px-4 py-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-sky-400 font-bold text-sky-950">{r.rank}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-bold text-white">{name(r)}</span>
                    {r.rank === 1 && (
                      <span className={`block text-xs font-semibold ${accent}`}>
                        {mode === "min" ? t.recColdestCity : t.recWarmestCity}
                      </span>
                    )}
                  </span>
                  <span className={`rounded-lg px-3 py-1.5 text-lg font-extrabold tabular-nums ${pill}`} dir="ltr">
                    {r.temp.toFixed(1)}°C
                  </span>
                </div>
              ))}
            </div>

            <ol className="mt-4 grid grid-cols-1 gap-x-4 gap-y-1.5 md:grid-cols-2">
              {rest.map((r) => (
                <li key={r.station} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[.04] px-3 py-1.5">
                  <span className="w-7 shrink-0 text-center text-sm font-bold text-sky-300 tabular-nums">{r.rank}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold text-white/90">{name(r)}</span>
                  <span className={`rounded-md px-2.5 py-0.5 font-bold tabular-nums ${pill}`} dir="ltr">
                    {r.temp.toFixed(1)}°C
                  </span>
                </li>
              ))}
            </ol>

            <p className="mt-5 text-center text-xs leading-relaxed text-white/55">
              {t.recPeriod} {endTime} {t.moroccoTime} · {data.stations} {t.recStations} · {t.recSource}
              {!full && (
                <> · <a href="/records" className="font-semibold text-sky-300 underline-offset-2 hover:underline">{t.recFull}</a></>
              )}
            </p>
          </>
        )}
      </div>
    </section>
  );
}
