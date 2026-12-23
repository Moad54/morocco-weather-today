"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Map as MapIcon, RefreshCw, Satellite, Snowflake } from "lucide-react";
import { CITIES } from "@/lib/cities";
import { T } from "@/lib/i18n";
import { useLang } from "@/lib/useLang";
import { useTheme } from "@/lib/useTheme";
import { Forecast, WeatherError, deriveAlerts, fetchAll, kind } from "@/lib/weather";
import { AlertsCard } from "@/components/AlertsCard";
import { CitiesPanel } from "@/components/CitiesPanel";
import { CurrentCard } from "@/components/CurrentCard";
import { DailyCard } from "@/components/DailyCard";
import { Dock, DockKey } from "@/components/Dock";
import { RecordsSection } from "@/components/RecordsSection";
import { Glass } from "@/components/Glass";
import { Header } from "@/components/Header";
import { HourlyCard } from "@/components/HourlyCard";
import { MapBoundary } from "@/components/MapBoundary";
import { LocState, MyCityCard } from "@/components/MyCityCard";
import { Detected, MANUAL_KEY, detectCity, dropLegacyKeys, readCache } from "@/lib/locate";
import { MetricsGrid } from "@/components/MetricsGrid";
import { RainChanceChart } from "@/components/RainChanceChart";
import { SunCard } from "@/components/SunCard";
import { ThunderCard } from "@/components/ThunderCard";
import { DaySel, WeeklyForecast } from "@/components/WeeklyForecast";

const WindyMap = dynamic(() => import("@/components/WindyMap"), { ssr: false, loading: () => <div className="skeleton h-[600px] sm:h-[640px]" /> });


type Problem = "network" | "rate" | "data";

export default function Page() {
  const [lang, setLang] = useLang();
  const [theme, setTheme] = useTheme();
  const [all, setAll] = useState<Forecast[] | null>(null);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [staleData, setStaleData] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [sel, setSel] = useState("casablanca");
  const [locState, setLocState] = useState<LocState>("asking");
  const [det, setDet] = useState<Detected | null>(null);
  const [manual, setManual] = useState(false);
  const [day, setDay] = useState<DaySel>(0);
  const [active, setActive] = useState<DockKey | null>(null);
  const lockUntil = useRef(0);
  const t = T[lang];

  const loadState = useRef({ inflight: false, fails: 0, nextTry: 0 });
  const load = useCallback(async () => {
    const st = loadState.current;
    if (st.inflight || Date.now() < st.nextTry) return; // dedupe + backoff, no retry storms
    st.inflight = true;
    try {
      const p = await fetchAll();
      setAll(p.forecasts); setUpdatedAt(p.updatedAt); setStaleData(p.stale); setProblem(null);
      st.fails = 0; st.nextTry = 0;
    } catch (e) {
      setProblem(e instanceof WeatherError ? e.reason : "network");
      st.fails += 1;
      st.nextTry = Date.now() + Math.min(30, 2 ** st.fails) * 60 * 1000; // 2,4,8…30 min
    } finally { st.inflight = false; }
  }, []);
  useEffect(() => {
    load();
    // Refresh at most every 20 min, only while the tab is visible.
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, 20 * 60 * 1000);
    window.addEventListener("online", load);
    return () => { clearInterval(id); window.removeEventListener("online", load); };
  }, [load]);

  // Manual city choice wins over auto-detection and persists across visits.
  const pick = useCallback((id: string) => {
    setSel(id); setManual(true);
    try { localStorage.setItem(MANUAL_KEY, id); } catch { /* private mode */ }
  }, []);

  const runDetect = useCallback(async (force: boolean) => {
    setLocState("asking");
    try {
      const d = await detectCity(lang, setLocState, force);
      setDet(d); setLocState("done");
      if (force) { setManual(false); try { localStorage.removeItem(MANUAL_KEY); } catch { /* noop */ } setSel(d.cityId); }
      else if (!localStorage.getItem(MANUAL_KEY)) setSel(d.cityId);
    } catch { setLocState("fail"); }
  }, [lang]);

  // On first load: restore a manual choice instantly, show a cached detection
  // instantly, otherwise auto-detect (GPS, then IP fallback).
  useEffect(() => {
    dropLegacyKeys(); // v1 could hold a wrong IP-based city (e.g. Casablanca)
    let saved: string | null = null;
    try { saved = localStorage.getItem(MANUAL_KEY); } catch { /* noop */ }
    if (saved && CITIES.some((c) => c.id === saved)) { setSel(saved); setManual(true); }
    const cached = readCache();
    if (cached) {
      setDet(cached); setLocState("done"); if (!saved) setSel(cached.cityId);
      // An IP-approximate cache must never be final: silently try GPS upgrade.
      if (cached.source === "ip" && !saved) {
        detectCity(lang, undefined, true, true)
          .then((d) => { setDet(d); setSel(d.cityId); })
          .catch(() => { /* keep approximate, card offers precise button */ });
      }
      return;
    }
    runDetect(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);


  const go = useCallback((k: DockKey) => {
    setActive(k);
    lockUntil.current = Date.now() + 900;
    const target = k === "wind" ? "wind" : k === "temp" ? "temperature" : k === "records" ? "records" : "map";
    document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // Highlight the dock item for the section currently crossing the middle of the screen.
  useEffect(() => {
    if (!all) return;
    const io = new IntersectionObserver((entries) => {
      if (Date.now() < lockUntil.current) return;
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        if (e.target.id !== "map") setActive(e.target.id === "wind" ? "wind" : "temp");
      }
    }, { rootMargin: "-45% 0px -45% 0px" });
    ["temperature", "wind", "map"].forEach((id) => { const n = document.getElementById(id); if (n) io.observe(n); });
    return () => io.disconnect();
  }, [all]);

  const idx = Math.max(0, CITIES.findIndex((c) => c.id === sel));
  // Weather-themed ambience hook (kept from the original app) from the selected city's live conditions.
  useEffect(() => {
    if (!all) return;
    const c = all[idx].current;
    document.body.dataset.wx = c.is_day ? kind(c.weather_code) : "night";
  }, [all, idx]);

  const alerts = useMemo(() => (all ? deriveAlerts(all) : []), [all]);
  const message = problem === "rate" ? t.errRate : problem === "data" ? t.errData : t.errBody;

  return (
    <main className="mx-auto max-w-[1560px] px-3 pb-32 pt-[calc(env(safe-area-inset-top,0px)+12px)] sm:px-5 lg:pb-8 lg:pe-6 lg:ps-28">
      <div className="shell">
        <Header lang={lang} t={t} onLang={setLang} theme={theme} onTheme={setTheme} sel={sel} onPick={pick} alerts={alerts} />

        <div className="mt-6"><MyCityCard state={locState} det={det} f={all ? all[Math.max(0, CITIES.findIndex((c) => c.id === (manual ? sel : det?.cityId)))] : null} lang={lang} t={t} manual={manual} manualCityId={manual ? sel : null} onRedetect={() => runDetect(true)} onPickCity={pick} /></div>

        <div className="mt-6 space-y-5">
            <div className="flex flex-wrap justify-end gap-2"><a href="/map" className="chip inline-flex items-center gap-2 px-4 py-2 text-sm" data-on="true"><MapIcon size={16}/>{t.fullMap} · Windy</a><a href="/satellite" className="chip inline-flex items-center gap-2 px-4 py-2 text-sm"><Satellite size={16}/> الأقمار الصناعية والرادار</a><a href="/records" className="chip inline-flex items-center gap-2 px-4 py-2 text-sm"><Snowflake size={16}/>{t.recMin} · 24h</a></div>
            {(problem || staleData) && all && <p className="text-center text-xs text-orange-300" role="alert">{typeof navigator !== "undefined" && !navigator.onLine ? t.offlineNote : t.stale}{updatedAt ? <> · {t.updated} <span dir="ltr">{new Date(updatedAt).toLocaleTimeString(lang === "ar" ? "ar-MA" : lang, { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Casablanca" })}</span></> : null}</p>}

            {!all && problem && (
              <Glass className="flex flex-col items-center gap-3 py-10 text-center">
                <AlertTriangle size={32} className="text-orange-300" />
                <h2 className="text-lg font-semibold">{t.errTitle}</h2>
                <p className="max-w-md text-sm text-white/65" role="alert">{message}</p>
                <button type="button" onClick={() => { loadState.current.nextTry = 0; load(); }} className="chip flex items-center gap-2 px-5 py-2 text-sm"><RefreshCw size={14} />{t.retry}</button>
              </Glass>
            )}
            {!all && !problem && (
              <div role="status" aria-label={t.loading} className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                <div className="skeleton h-80" /><div className="skeleton h-80 lg:col-span-2" />
              </div>
            )}

            {all && (<>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              <CurrentCard city={CITIES[idx]} f={all[idx]} lang={lang} t={t} />
              <section id="temperature" aria-label={t.daily} className="min-w-0 lg:col-span-2">
                <WeeklyForecast f={all[idx]} lang={lang} t={t} sel={day} onSel={setDay} />
              </section>
            </div>
            <RainChanceChart f={all[idx]} lang={lang} t={t} sel={day} />

            </>)}

            {/* Map, satellite and records never depend on the cities fetch. */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
              <section id="map" aria-label={t.weatherMap} className="min-w-0"><MapBoundary t={t}><WindyMap lang={lang} t={t} onLang={setLang} embedded /></MapBoundary></section>
              {all && (
              <div className="relative h-[480px] xl:h-auto">
                <div className="h-full xl:absolute xl:inset-0"><CitiesPanel all={all} sel={sel} lang={lang} t={t} onPick={pick} /></div>
              </div>
              )}
            </div>

            <RecordsSection lang={lang} t={t} />

            {all && (<>

            <div className="space-y-5">
              <HourlyCard f={all[idx]} t={t} />
              <MetricsGrid f={all[idx]} t={t} />
            </div>
            <DailyCard f={all[idx]} lang={lang} t={t} />
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3">
              <SunCard f={all[idx]} t={t} />
              <ThunderCard all={all} lang={lang} t={t} onPick={pick} />
              <AlertsCard all={all} lang={lang} t={t} />
            </div>
            </>)}
            <Dock active={active} t={t} onSelect={go} />
        </div>
      </div>
    </main>
  );
}
