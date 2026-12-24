"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Cloud, CloudRain, LocateFixed, Maximize, Minus, Moon, Pause, Play, Plus, RefreshCw, Satellite, Sun, Thermometer, Wind } from "lucide-react";
import { ESRI_ATTRIBUTION, ESRI_DARK_REF, OSM_ATTRIBUTION, OSM_TILES, WIKIMEDIA_ATTRIBUTION, WIKIMEDIA_TILES } from "@/lib/basemaps";
import { GIBS, gibsUrl, probeGibsLatest, ymdUTC } from "@/lib/gibs";
import { CITIES } from "@/lib/cities";
import type { Forecast } from "@/lib/weather";
import type { Dict, Lang } from "@/lib/i18n";

type LayerId = "satellite" | "clouds" | "rain" | "temp" | "wind";
type Frame = { time: number; path: string };

const LABELS: Record<Lang, Record<string, string>> = {
  ar: { satellite: "القمر الصناعي", clouds: "السحب", rain: "المطر", temp: "الحرارة", wind: "الرياح", day: "النهار", night: "الليل", play: "تشغيل حركة السحب", pause: "إيقاف", source: "المصدر: NASA GIBS / EOSDIS · RainViewer · Open-Meteo", imagery: "تاريخ الصورة", latest: "أحدث صورة متاحة", err: "تعذر تحميل صور القمر الصناعي حالياً", retry: "إعادة المحاولة", loading: "جاري البحث عن أحدث صورة متاحة فعلاً…", daily: "صور يومية، الحركة يوم-بيوم وليست بثاً لحظياً", radarAt: "إطار الرادار", morocco: "المغرب" },
  fr: { satellite: "Satellite", clouds: "Nuages", rain: "Pluie", temp: "Température", wind: "Vent", day: "Jour", night: "Nuit", play: "Animer les nuages", pause: "Pause", source: "Source : NASA GIBS / EOSDIS · RainViewer · Open-Meteo", imagery: "Image du", latest: "Dernière image disponible", err: "Imagerie satellite indisponible pour le moment", retry: "Réessayer", loading: "Recherche de la dernière image réellement disponible…", daily: "Images quotidiennes, animation jour par jour, pas un flux en direct", radarAt: "Image radar", morocco: "Maroc" },
  en: { satellite: "Satellite", clouds: "Clouds", rain: "Rain", temp: "Temperature", wind: "Wind", day: "Day", night: "Night", play: "Play cloud movement", pause: "Pause", source: "Source: NASA GIBS / EOSDIS · RainViewer · Open-Meteo", imagery: "Imagery date", latest: "Latest available imagery", err: "Satellite imagery unavailable right now", retry: "Retry", loading: "Finding the latest imagery actually available…", daily: "Daily imagery, day-by-day animation, not a live stream", radarAt: "Radar frame", morocco: "Morocco" },
};

const tempColor = (v: number) => v <= 0 ? "#7dd3fc" : v <= 8 ? "#38bdf8" : v <= 15 ? "#34d399" : v <= 22 ? "#facc15" : v <= 30 ? "#fb923c" : "#f87171";
const fmtUTC = (s: number) => new Date(s * 1000).toLocaleString("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + " UTC";

export default function ZoomSatMap({ all, lang, t, onPick }: { all: Forecast[] | null; lang: Lang; t: Dict; onPick?: (id: string) => void }) {
  const wrapEl = useRef<HTMLDivElement>(null), mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null), overlay = useRef<L.TileLayer | null>(null), markers = useRef<L.LayerGroup | null>(null);
  const [layer, setLayer] = useState<LayerId>("satellite");
  const isNight = new Date().getUTCHours() + 1 >= 19 || new Date().getUTCHours() + 1 < 7;
  const [night, setNight] = useState(isNight);
  const [latest, setLatest] = useState<string | null>(null);
  const [probeFail, setProbeFail] = useState(false);
  const [dayBack, setDayBack] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [frames, setFrames] = useState<Frame[]>([]);
  const [rainHost, setRainHost] = useState("");
  const [frame, setFrame] = useState(0);
  const [retryTick, setRetryTick] = useState(0);
  const s = LABELS[lang];
  const gibsKey = layer === "clouds" ? "ir" : night ? "ir" : "terra";
  const date = latest ? ymdUTC(new Date(Date.parse(latest + "T00:00:00Z") - dayBack * 86400000)) : null;

  // Map init: bright OSM basemap (never black), Morocco framed, labels pane on top.
  useEffect(() => {
    if (!mapEl.current || map.current) return;
    const m = L.map(mapEl.current, { zoomControl: false, minZoom: 3, maxZoom: 10, worldCopyJump: true });
    map.current = m;
    m.fitBounds([[20.5, -17.5], [36.2, -0.5]]);
    const chain: [string, string][] = [[OSM_TILES, OSM_ATTRIBUTION], [WIKIMEDIA_TILES, WIKIMEDIA_ATTRIBUTION]];
    let idx = 0, errors = 0;
    const addBase = () => {
      const tl = L.tileLayer(chain[idx][0], { maxZoom: 16, attribution: chain[idx][1] });
      tl.on("tileerror", () => { if (++errors < 4 || idx >= chain.length - 1) return; errors = 0; idx++; tl.remove(); addBase(); });
      tl.addTo(m);
    };
    addBase();
    m.createPane("labels"); const lp = m.getPane("labels"); if (lp) { lp.style.zIndex = "650"; lp.style.pointerEvents = "none"; }
    L.tileLayer(ESRI_DARK_REF, { maxZoom: 16, pane: "labels", attribution: ESRI_ATTRIBUTION }).addTo(m);
    markers.current = L.layerGroup().addTo(m);
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(mapEl.current);
    setTimeout(() => m.invalidateSize(), 60);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);

  // Probe newest real GIBS date for the active satellite/cloud layer.
  useEffect(() => {
    if (layer !== "satellite" && layer !== "clouds") return;
    let dead = false; setLatest(null); setProbeFail(false); setDayBack(0);
    probeGibsLatest(GIBS[gibsKey]).then((d) => { if (dead) return; setLatest(d); setProbeFail(!d); });
    return () => { dead = true; };
  }, [layer, gibsKey, retryTick]);

  // RainViewer frames for the Rain layer.
  useEffect(() => {
    if (layer !== "rain") return;
    const ac = new AbortController();
    fetch("https://api.rainviewer.com/public/weather-maps.json", { signal: ac.signal })
      .then((r) => { if (!r.ok) throw new Error("http"); return r.json(); })
      .then((j) => { const f: Frame[] = j?.radar?.past ?? []; setFrames(f); setRainHost(j?.host ?? ""); setFrame(Math.max(0, f.length - 1)); })
      .catch(() => { setFrames([]); setRainHost(""); });
    return () => ac.abort();
  }, [layer, retryTick]);

  // Overlay painting per layer.
  useEffect(() => {
    const m = map.current; if (!m) return;
    overlay.current?.remove(); overlay.current = null;
    markers.current?.clearLayers();
    if (layer === "satellite" || layer === "clouds") {
      if (!date) return;
      const g = GIBS[gibsKey];
      const tl = L.tileLayer(gibsUrl(g, date), { opacity: 0.92, className: gibsKey === "ir" ? "sat-bright" : undefined, maxNativeZoom: g.max, maxZoom: 10, attribution: "Imagery courtesy NASA GIBS / EOSDIS" });
      tl.addTo(m); overlay.current = tl;
      return () => { tl.remove(); if (overlay.current === tl) overlay.current = null; };
    }
    if (layer === "rain") {
      const f = frames[frame]; if (!f || !rainHost) return;
      const tl = L.tileLayer(`${rainHost}${f.path}/256/{z}/{x}/{y}/2/1_0.png`, { opacity: 0.85, maxNativeZoom: 7, maxZoom: 10, attribution: "Weather data © RainViewer" });
      tl.addTo(m); overlay.current = tl;
      return () => { tl.remove(); if (overlay.current === tl) overlay.current = null; };
    }
    if ((layer === "temp" || layer === "wind") && all && markers.current) {
      CITIES.forEach((c, i) => {
        const cur = all[i]?.current; if (!cur) return;
        const html = layer === "temp"
          ? `<div style="background:${tempColor(cur.temperature_2m)};color:#0b1220;font-weight:700;font-size:12px;border-radius:999px;padding:2px 7px;box-shadow:0 1px 6px rgba(0,0,0,.45);white-space:nowrap">${Math.round(cur.temperature_2m)}°</div>`
          : `<div style="display:flex;align-items:center;gap:2px;background:rgba(11,18,32,.82);color:#e0f2fe;font-weight:700;font-size:11px;border-radius:999px;padding:2px 7px;box-shadow:0 1px 6px rgba(0,0,0,.45);white-space:nowrap"><span style="display:inline-block;transform:rotate(${(cur.wind_direction_10m + 180) % 360}deg)">↑</span>${Math.round(cur.wind_speed_10m)}</div>`;
        const mk = L.marker([c.lat, c.lon], { icon: L.divIcon({ className: "", html, iconSize: undefined }) });
        mk.bindTooltip(`${c[lang]}${layer === "temp" ? ` · ${Math.round(cur.temperature_2m)}°C` : ` · ${Math.round(cur.wind_speed_10m)} km/h`}`);
        if (onPick) mk.on("click", () => onPick(c.id));
        mk.addTo(markers.current!);
      });
    }
  }, [layer, date, gibsKey, frames, frame, rainHost, all, lang, onPick]);

  // Animation: satellite/clouds day-by-day; rain frame-by-frame.
  useEffect(() => {
    if (!playing) return;
    if (layer === "rain") {
      if (frames.length < 2) return;
      const id = window.setInterval(() => setFrame((v) => (v + 1) % frames.length), 700);
      return () => window.clearInterval(id);
    }
    if (!latest) return;
    const id = window.setInterval(() => setDayBack((v) => (v <= 0 ? 13 : v - 1)), 1100);
    return () => window.clearInterval(id);
  }, [playing, layer, frames.length, latest]);

  const fullscreen = useCallback(() => {
    const el = wrapEl.current; if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else el.requestFullscreen?.().catch(() => {});
    setTimeout(() => map.current?.invalidateSize(), 350);
  }, []);

  const chip = (id: LayerId, icon: React.ReactNode, label: string) => (
    <button key={id} type="button" onClick={() => { setLayer(id); setPlaying(false); }} data-on={layer === id}
      className="chip flex items-center gap-1.5 px-3 py-2 text-xs font-semibold backdrop-blur" style={layer === id ? { background: "rgba(14,165,233,.9)", color: "#fff" } : { background: "rgba(11,18,32,.72)", color: "#e2e8f0" }}>
      {icon}{label}
    </button>
  );
  const ctrl = "grid h-10 w-10 place-items-center rounded-full text-white shadow-lg backdrop-blur";
  const ctrlStyle = { background: "rgba(11,18,32,.78)" } as const;
  const showTimeline = layer === "satellite" || layer === "clouds" || layer === "rain";

  return (
    <div ref={wrapEl} className="glass relative overflow-hidden !rounded-3xl" dir="ltr">
      <div ref={mapEl} className="h-[540px] w-full sm:h-[640px]" style={{ background: "#dbeafe" }} />
      {/* Layer chips */}
      <div className="absolute start-3 top-3 z-[700] flex max-w-[calc(100%-76px)] flex-wrap gap-1.5" dir={lang === "ar" ? "rtl" : "ltr"}>
        {chip("satellite", <Satellite size={14} />, s.satellite)}
        {chip("clouds", <Cloud size={14} />, s.clouds)}
        {chip("rain", <CloudRain size={14} />, s.rain)}
        {chip("temp", <Thermometer size={14} />, s.temp)}
        {chip("wind", <Wind size={14} />, s.wind)}
        {layer === "satellite" && (
          <button type="button" onClick={() => setNight((v) => !v)} className="chip flex items-center gap-1.5 px-3 py-2 text-xs font-semibold backdrop-blur" style={{ background: "rgba(11,18,32,.72)", color: "#fde68a" }}>
            {night ? <Moon size={14} /> : <Sun size={14} />}{night ? s.night : s.day}
          </button>
        )}
      </div>
      {/* Zoom / fullscreen / locate */}
      <div className="absolute end-3 top-3 z-[700] flex flex-col gap-2">
        <button type="button" aria-label={t.zoomIn} className={ctrl} style={ctrlStyle} onClick={() => map.current?.zoomIn()}><Plus size={18} /></button>
        <button type="button" aria-label={t.zoomOut} className={ctrl} style={ctrlStyle} onClick={() => map.current?.zoomOut()}><Minus size={18} /></button>
        <button type="button" aria-label="Fullscreen" className={ctrl} style={ctrlStyle} onClick={fullscreen}><Maximize size={17} /></button>
        <button type="button" aria-label={s.morocco} className={ctrl} style={ctrlStyle} onClick={() => map.current?.fitBounds([[20.5, -17.5], [36.2, -0.5]])}><LocateFixed size={17} /></button>
      </div>
      {/* Error + retry, never silent black */}
      {(layer === "satellite" || layer === "clouds") && probeFail && (
        <div className="absolute inset-x-3 top-1/2 z-[700] mx-auto max-w-sm -translate-y-1/2 rounded-2xl p-4 text-center text-sm text-white shadow-xl" style={{ background: "rgba(11,18,32,.88)" }} dir={lang === "ar" ? "rtl" : "ltr"}>
          <p>{s.err}</p>
          <button type="button" className="chip mx-auto mt-3 flex items-center gap-2 px-4 py-2 text-xs" onClick={() => setRetryTick((v) => v + 1)}><RefreshCw size={14} />{s.retry}</button>
        </div>
      )}
      {/* Bottom timeline + source */}
      <div className="absolute inset-x-0 bottom-0 z-[700] px-3 pb-3" dir={lang === "ar" ? "rtl" : "ltr"}>
        <div className="rounded-2xl px-3 py-2.5 text-white shadow-xl backdrop-blur" style={{ background: "rgba(11,18,32,.82)" }}>
          {showTimeline && (
            <div className="flex items-center gap-3">
              <button type="button" aria-label={playing ? s.pause : s.play} onClick={() => setPlaying((v) => !v)}
                className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white" style={{ background: "rgba(14,165,233,.95)" }}>
                {playing ? <Pause size={17} /> : <Play size={17} />}
              </button>
              {layer === "rain" ? (
                <input aria-label={s.radarAt} type="range" min={0} max={Math.max(0, frames.length - 1)} value={Math.min(frame, Math.max(0, frames.length - 1))}
                  onChange={(e) => setFrame(Number(e.target.value))} className="min-w-0 flex-1" disabled={!frames.length} dir="ltr" />
              ) : (
                <input aria-label={s.imagery} type="range" min={0} max={13} step={1} value={13 - dayBack} disabled={!latest}
                  onChange={(e) => setDayBack(13 - Number(e.target.value))} className="min-w-0 flex-1" dir="ltr" />
              )}
              <span className="shrink-0 text-xs font-semibold" dir="ltr">
                {layer === "rain" ? (frames[frame] ? fmtUTC(frames[frame].time) : "…") : date ? `${date} UTC` : "…"}
              </span>
            </div>
          )}
          <p className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 text-[11px] text-white/65">
            <span>{s.source}</span>
            <span>{(layer === "satellite" || layer === "clouds")
              ? latest ? `${s.latest}: ${latest} UTC · ${s.daily}` : s.loading
              : layer === "rain" ? `${s.radarAt}: ${frames[frame] ? fmtUTC(frames[frame].time) : "…"}` : s.source}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
