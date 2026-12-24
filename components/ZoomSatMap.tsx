"use client";
// Zoom Earth-style integrated weather map platform (design reference only —
// no Zoom Earth tiles/data). Real free sources: NASA GIBS satellite imagery,
// Open-Meteo forecast grids via server-cached /api/grid, RainViewer radar.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Cloud, CloudRain, Droplets, Gauge, LocateFixed, Maximize, Minus, Moon, Pause, Play, Plus, RefreshCw, Satellite, Snowflake, Sun, Thermometer, Tornado, Wind, X } from "lucide-react";
import { ESRI_ATTRIBUTION, ESRI_DARK_REF, OSM_ATTRIBUTION, OSM_TILES, WIKIMEDIA_ATTRIBUTION, WIKIMEDIA_TILES } from "@/lib/basemaps";
import { GIBS, gibsUrl, probeGibsLatest, ymdUTC } from "@/lib/gibs";
import { EUMET_ATTRIBUTION, EUMET_FRAMES, EUMET_LAYERS, EUMET_STEP_MIN, EUMET_WMS, eumetTimeISO, probeEumetLatest } from "@/lib/eumetsat";
import { CITIES } from "@/lib/cities";
import { fetchGrid, nowIndex, sampleVar, sampleWindUV, type GridData } from "@/lib/grid";
import { colorAt, layerDef, type LayerId as GridLayerId } from "@/lib/layers";
import type { Forecast } from "@/lib/weather";
import type { Dict, Lang } from "@/lib/i18n";

type LayerId = "satellite" | "wind" | "rain" | "temp" | "clouds" | "snow" | "pressure" | "humidity" | "gusts";
type Frame = { time: number; path: string };
const GRID_LAYERS: LayerId[] = ["wind", "rain", "temp", "clouds", "snow", "pressure", "humidity", "gusts"];
// City-current fallback vars (real current values) if a grid fetch fails.
const CITY_VAR: Partial<Record<LayerId, string>> = {
  wind: "wind_speed_10m", rain: "precipitation", temp: "temperature_2m", clouds: "cloud_cover",
  pressure: "pressure_msl", humidity: "relative_humidity_2m", gusts: "wind_gusts_10m",
};

const LABELS: Record<Lang, Record<string, string>> = {
  ar: { satellite: "القمر الصناعي", wind: "الرياح", rain: "المطر", temp: "الحرارة", clouds: "السحب", snow: "الثلج", pressure: "الضغط", humidity: "الرطوبة", gusts: "هبات الرياح", day: "النهار", night: "الليل", play: "تشغيل", pause: "إيقاف", now: "الآن", radar: "رادار", err: "تعذر تحميل بيانات هذه الطبقة حالياً", retry: "إعادة المحاولة", loading: "جاري البحث عن أحدث صورة متاحة فعلاً…", daily: "صور كل 10 دقائق، الحركة عبر آخر 3 ساعات", imagery: "تاريخ الصورة", latest: "أحدث صورة متاحة", radarAt: "إطار الرادار", morocco: "المغرب", northAfrica: "شمال إفريقيا", observed: "وقت الرصد", frequency: "صور قمر صناعي كل 10 دقائق (EUMETSAT)", updated: "آخر تحديث", model: "نموذج Open-Meteo", past: "الماضي", forecast: "التوقعات", tap: "اضغط على أي مكان لمعرفة الطقس فيه", unavailable: "هذه الطبقة غير متاحة حالياً من المصدر المجاني" },
  fr: { satellite: "Satellite", wind: "Vent", rain: "Pluie", temp: "Température", clouds: "Nuages", snow: "Neige", pressure: "Pression", humidity: "Humidité", gusts: "Rafales", day: "Jour", night: "Nuit", play: "Lecture", pause: "Pause", now: "Maintenant", radar: "Radar", err: "Données de cette couche indisponibles pour le moment", retry: "Réessayer", loading: "Recherche de la dernière image réellement disponible…", daily: "Images toutes les 10 minutes, animation sur 3 heures", imagery: "Image du", latest: "Dernière image disponible", radarAt: "Image radar", morocco: "Maroc", northAfrica: "Afrique du Nord", observed: "Observation", frequency: "Images satellite toutes les 10 minutes (EUMETSAT)", updated: "Mis à jour", model: "Modèle Open-Meteo", past: "Passé", forecast: "Prévision", tap: "Touchez un endroit pour sa météo", unavailable: "Cette couche est indisponible via la source gratuite" },
  en: { satellite: "Satellite", wind: "Wind", rain: "Rain", temp: "Temperature", clouds: "Clouds", snow: "Snow", pressure: "Pressure", humidity: "Humidity", gusts: "Gusts", day: "Day", night: "Night", play: "Play", pause: "Pause", now: "Now", radar: "Radar", err: "This layer's data is unavailable right now", retry: "Retry", loading: "Finding the latest imagery actually available…", daily: "10-minute imagery, animation over the last 3 hours", imagery: "Imagery date", latest: "Latest available imagery", radarAt: "Radar frame", morocco: "Morocco", northAfrica: "North Africa", observed: "Observed", frequency: "Satellite imagery every 10 minutes (EUMETSAT)", updated: "Updated", model: "Open-Meteo model", past: "Past", forecast: "Forecast", tap: "Tap anywhere for its weather", unavailable: "This layer is unavailable from the free source right now" },
};

// Default view: all of North Africa, Mauritania -> Egypt incl. Mediterranean coast.
const NA_BOUNDS: [[number, number], [number, number]] = [[15, -17.5], [37.5, 35]];
const MOROCCO_BOUNDS: [[number, number], [number, number]] = [[20.5, -17.5], [36.2, -0.5]];
// North African capitals (capital=true) and major cities, labeled at default zoom.
const NA_CITIES: { ar: string; fr: string; en: string; lat: number; lon: number; capital?: boolean }[] = [
  { ar: "الرباط", fr: "Rabat", en: "Rabat", lat: 34.02, lon: -6.84, capital: true },
  { ar: "الجزائر", fr: "Alger", en: "Algiers", lat: 36.75, lon: 3.06, capital: true },
  { ar: "تونس", fr: "Tunis", en: "Tunis", lat: 36.8, lon: 10.18, capital: true },
  { ar: "طرابلس", fr: "Tripoli", en: "Tripoli", lat: 32.9, lon: 13.19, capital: true },
  { ar: "القاهرة", fr: "Le Caire", en: "Cairo", lat: 30.04, lon: 31.24, capital: true },
  { ar: "نواكشوط", fr: "Nouakchott", en: "Nouakchott", lat: 18.09, lon: -15.95, capital: true },
  { ar: "العيون", fr: "Laâyoune", en: "Laayoune", lat: 27.15, lon: -13.2 },
  { ar: "الداخلة", fr: "Dakhla", en: "Dakhla", lat: 23.68, lon: -15.93 },
  { ar: "وهران", fr: "Oran", en: "Oran", lat: 35.7, lon: -0.64 },
  { ar: "قسنطينة", fr: "Constantine", en: "Constantine", lat: 36.36, lon: 6.61 },
  { ar: "تمنراست", fr: "Tamanrasset", en: "Tamanrasset", lat: 22.79, lon: 5.52 },
  { ar: "صفاقس", fr: "Sfax", en: "Sfax", lat: 34.74, lon: 10.76 },
  { ar: "مصراتة", fr: "Misrata", en: "Misrata", lat: 32.38, lon: 15.09 },
  { ar: "بنغازي", fr: "Benghazi", en: "Benghazi", lat: 32.12, lon: 20.07 },
  { ar: "سبها", fr: "Sabha", en: "Sabha", lat: 27.04, lon: 14.43 },
  { ar: "الإسكندرية", fr: "Alexandrie", en: "Alexandria", lat: 31.2, lon: 29.92 },
  { ar: "الأقصر", fr: "Louxor", en: "Luxor", lat: 25.69, lon: 32.64 },
  { ar: "أسوان", fr: "Assouan", en: "Aswan", lat: 24.09, lon: 32.9 },
  { ar: "نواذيبو", fr: "Nouadhibou", en: "Nouadhibou", lat: 20.93, lon: -17.03 },
];

const fmtUTC = (s: number) => new Date(s * 1000).toLocaleString("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + " UTC";
const fmtMorocco = (ms: number) => new Date(ms).toLocaleString("en-GB", { timeZone: "Africa/Casablanca", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

export default function ZoomSatMap({ all, lang, t, onPick }: { all: Forecast[] | null; lang: Lang; t: Dict; onPick?: (id: string) => void }) {
  const wrapEl = useRef<HTMLDivElement>(null), mapEl = useRef<HTMLDivElement>(null);
  const fieldCv = useRef<HTMLCanvasElement>(null), partCv = useRef<HTMLCanvasElement>(null);
  const map = useRef<L.Map | null>(null), overlay = useRef<L.TileLayer | null>(null), markers = useRef<L.LayerGroup | null>(null), capitals = useRef<L.LayerGroup | null>(null);
  const [layer, setLayer] = useState<LayerId>("satellite");
  const isNight = new Date().getUTCHours() + 1 >= 19 || new Date().getUTCHours() + 1 < 7;
  const [night, setNight] = useState(isNight);
  const [latest, setLatest] = useState<string | null>(null);
  const [probeFail, setProbeFail] = useState(false);
  const [dayBack, setDayBack] = useState(0);
  const [satLatest, setSatLatest] = useState<number | null>(null); // EUMETView latest frame ms
  const [satLive, setSatLive] = useState(false); // true = EUMETView 10-min, false = GIBS fallback
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [frames, setFrames] = useState<Frame[]>([]);
  const [rainHost, setRainHost] = useState("");
  const [frame, setFrame] = useState(0);
  const [radarOn, setRadarOn] = useState(false);
  const [radarFail, setRadarFail] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [grids, setGrids] = useState<Record<string, GridData | null>>({});
  const [gridErr, setGridErr] = useState<Record<string, boolean>>({});
  const [hour, setHour] = useState<number | null>(null);
  const [particlesOn, setParticlesOn] = useState(true);
  const [point, setPoint] = useState<{ lat: number; lon: number } | null>(null);
  const [viewTick, setViewTick] = useState(0);
  const s = LABELS[lang];
  const gibsKey = night ? "ir" : "aqua";
  const date = latest ? ymdUTC(new Date(Date.parse(latest + "T00:00:00Z") - dayBack * 86400000)) : null;
  const satFrameMs = satLatest != null ? satLatest - dayBack * EUMET_STEP_MIN * 60000 : null;
  const def = layer !== "satellite" ? layerDef(layer as GridLayerId) : null;
  const grid = def?.group ? grids[def.group] ?? null : null;
  const mainGrid = grids.main ?? null;
  const times = mainGrid?.times ?? grids.extra?.times ?? [];
  const nowIdx = mainGrid ? nowIndex(mainGrid) : 24;
  const h = hour ?? nowIdx;

  const stateRef = useRef({ layer, hour: h, particlesOn });
  stateRef.current = { layer, hour: h, particlesOn };
  const gridsRef = useRef(grids); gridsRef.current = grids;
  const allRef = useRef(all); allRef.current = all;

  // IDW interpolation from real current city values (fallback field / particles).
  const idw = useCallback((varName: string, lat: number, lon: number): number | null => {
    const a = allRef.current; if (!a) return null;
    let sum = 0, w = 0;
    CITIES.forEach((c, i) => {
      const v = (a[i]?.current as unknown as Record<string, number | undefined>)?.[varName];
      if (typeof v !== "number") return;
      const d2 = (c.lat - lat) ** 2 + (c.lon - lon) ** 2;
      const weight = 1 / (d2 + 0.04);
      sum += v * weight; w += weight;
    });
    return w > 0 ? sum / w : null;
  }, []);

  // Map init: bright OSM basemap (never black), Morocco framed, labels on top.
  useEffect(() => {
    if (!mapEl.current || map.current) return;
    const m = L.map(mapEl.current, { zoomControl: false, minZoom: 3, maxZoom: 10, worldCopyJump: true });
    map.current = m;
    m.fitBounds(NA_BOUNDS);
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
    capitals.current = L.layerGroup().addTo(m);
    m.on("moveend zoomend resize", () => setViewTick((v) => v + 1));
    m.on("click", (e: L.LeafletMouseEvent) => setPoint({ lat: e.latlng.lat, lon: e.latlng.lng }));
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(mapEl.current);
    setTimeout(() => m.invalidateSize(), 60);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);

  // Lazily fetch the grid group a layer needs (server-cached /api/grid).
  const ensureGrid = useCallback((group: string) => {
    if (gridsRef.current[group]) return;
    fetchGrid("best_match", group)
      .then((g) => { setGrids((p) => ({ ...p, [group]: g })); setGridErr((p) => ({ ...p, [group]: false })); })
      .catch(() => setGridErr((p) => ({ ...p, [group]: true })));
  }, []);
  useEffect(() => {
    if (def?.group) ensureGrid(def.group);
    if (layer === "wind" || point) ensureGrid("extra"); // gusts for wind/point values
    if (particlesOn && layer === "satellite") ensureGrid("main");
  }, [def?.group, layer, point, particlesOn, ensureGrid, retryTick]);
  useEffect(() => { if (mainGrid && hour == null) setHour(nowIndex(mainGrid)); }, [mainGrid, hour]);

  // Satellite: EUMETSAT EUMETView 10-minute geostationary imagery first
  // (near-live); NASA GIBS daily only as fallback if EUMETView is down.
  useEffect(() => {
    if (layer !== "satellite") return;
    let dead = false; setLatest(null); setSatLatest(null); setSatLive(false); setProbeFail(false); setDayBack(0);
    probeEumetLatest(night).then((t) => {
      if (dead) return;
      if (t != null) { setSatLatest(t); setSatLive(true); return; }
      probeGibsLatest(GIBS[gibsKey]).then((d) => { if (dead) return; setLatest(d); setProbeFail(!d); });
    });
    return () => { dead = true; };
  }, [layer, gibsKey, night, retryTick]);

  // RainViewer radar frames (rain layer overlay).
  useEffect(() => {
    if (layer !== "rain" || !radarOn) return;
    const ac = new AbortController(); setRadarFail(false);
    fetch("https://api.rainviewer.com/public/weather-maps.json", { signal: ac.signal })
      .then((r) => { if (!r.ok) throw new Error("http"); return r.json(); })
      .then((j) => { const f: Frame[] = j?.radar?.past ?? []; if (!f.length) throw new Error("empty"); setFrames(f); setRainHost(j?.host ?? ""); setFrame(f.length - 1); })
      .catch(() => { if (!ac.signal.aborted) setRadarFail(true); });
    return () => ac.abort();
  }, [layer, radarOn, retryTick]);

  // Raster overlays: GIBS satellite, RainViewer radar.
  useEffect(() => {
    const m = map.current; if (!m) return;
    overlay.current?.remove(); overlay.current = null;
    if (layer === "satellite" && satLive && satFrameMs != null) {
      const tl = L.tileLayer.wms(EUMET_WMS, {
        layers: night ? EUMET_LAYERS.night : EUMET_LAYERS.day,
        format: "image/png", transparent: true, opacity: 0.96, maxZoom: 10,
        className: night ? "sat-bright" : undefined,
        attribution: EUMET_ATTRIBUTION,
        // @ts-expect-error WMS TIME dimension param
        time: eumetTimeISO(satFrameMs),
      });
      tl.addTo(m); overlay.current = tl;
      return () => { tl.remove(); if (overlay.current === tl) overlay.current = null; };
    }
    if (layer === "satellite" && date) {
      const g = GIBS[gibsKey];
      const tl = L.tileLayer(gibsUrl(g, date), { opacity: 0.92, className: gibsKey === "ir" ? "sat-bright" : undefined, maxNativeZoom: g.max, maxZoom: 10, attribution: "Imagery courtesy NASA GIBS / EOSDIS" });
      tl.addTo(m); overlay.current = tl;
      return () => { tl.remove(); if (overlay.current === tl) overlay.current = null; };
    }
    if (layer === "rain" && radarOn && frames[frame] && rainHost) {
      const tl = L.tileLayer(`${rainHost}${frames[frame].path}/256/{z}/{x}/{y}/2/1_0.png`, { opacity: 0.85, maxNativeZoom: 7, maxZoom: 10, attribution: "Weather data © RainViewer" });
      tl.addTo(m); overlay.current = tl;
      return () => { tl.remove(); if (overlay.current === tl) overlay.current = null; };
    }
  }, [layer, date, gibsKey, satLive, satFrameMs, night, radarOn, frames, frame, rainHost, viewTick]);

  // Color field canvas for grid layers (interpolated; city-IDW fallback).
  const layerUnavailable = !!def && !grid && !!gridErr[def.group ?? ""] && !(CITY_VAR[layer] && all);
  useEffect(() => {
    const cv = fieldCv.current, m = map.current;
    if (!cv || !m) return;
    const rect = m.getContainer().getBoundingClientRect();
    cv.width = Math.round(rect.width); cv.height = Math.round(rect.height);
    const ctx = cv.getContext("2d"); if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (!def?.var || !def.scale.length || layerUnavailable) return;
    const OW = 300, OH = 225;
    const off = document.createElement("canvas"); off.width = OW; off.height = OH;
    const octx = off.getContext("2d")!;
    const img = octx.createImageData(OW, OH);
    const nw = m.containerPointToLatLng([0, 0]), se = m.containerPointToLatLng([cv.width, cv.height]);
    for (let j = 0; j < OH; j++) {
      const lat = nw.lat + ((se.lat - nw.lat) * j) / (OH - 1);
      if (lat < 15 || lat > 37.5) continue;
      for (let i = 0; i < OW; i++) {
        const lon = nw.lng + ((se.lng - nw.lng) * i) / (OW - 1);
        if (lon < -17.5 || lon > 35) continue;
        // City-IDW fallback covers Morocco only; never extrapolate it across North Africa.
        const inMorocco = lat >= 20 && lat <= 36.5 && lon >= -18 && lon <= 0;
        const v = grid ? sampleVar(grid, def.var, h, lat, lon) : CITY_VAR[layer] && inMorocco ? idw(CITY_VAR[layer]!, lat, lon) : null;
        if (v == null) continue;
        const [r, g, b, a] = colorAt(def.scale, v);
        const k = (j * OW + i) * 4;
        img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = a;
      }
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = layer === "clouds" ? 0.95 : 0.82;
    ctx.drawImage(off, 0, 0, cv.width, cv.height);
    ctx.globalAlpha = 1;
  }, [layer, def, grid, h, viewTick, idw, all, layerUnavailable]);

  // Animated wind particles from grid wind vectors (city fallback).
  useEffect(() => {
    const cv = partCv.current, m = map.current;
    if (!cv || !m || !particlesOn) return;
    const ctx = cv.getContext("2d"); if (!ctx) return;
    const count = window.innerWidth < 640 ? 1100 : 2000;
    const ps = Array.from({ length: count }, () => ({ x: 0, y: 0, age: 0, max: 0 }));
    let w = 0, hh = 0, raf = 0;
    const respawn = (p: (typeof ps)[number]) => { p.x = Math.random() * w; p.y = Math.random() * hh; p.age = 0; p.max = 50 + Math.random() * 90; };
    const size = () => { const r = m.getContainer().getBoundingClientRect(); w = cv.width = Math.round(r.width); hh = cv.height = Math.round(r.height); ps.forEach(respawn); };
    size();
    const frameFn = () => {
      const g = gridsRef.current.main;
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0,.08)"; ctx.fillRect(0, 0, w, hh);
      ctx.globalCompositeOperation = "source-over";
      ctx.lineWidth = 1.3; ctx.lineCap = "round";
      if (g || allRef.current) {
        const k = 0.045 * Math.pow(2, (m.getZoom() - 5) * 0.55);
        for (const p of ps) {
          const ll = m.containerPointToLatLng([p.x, p.y]);
          let v = g ? sampleWindUV(g, stateRef.current.hour, ll.lat, ll.lng) : null;
          if (!v && allRef.current) {
            const sp = idw("wind_speed_10m", ll.lat, ll.lng), dir = idw("wind_direction_10m", ll.lat, ll.lng);
            if (sp != null && dir != null) { const r = (dir * Math.PI) / 180; v = [-sp * Math.sin(r), -sp * Math.cos(r)]; }
          }
          if (!v || ++p.age > p.max) { respawn(p); continue; }
          const sp = Math.hypot(v[0], v[1]);
          const nx = p.x + v[0] * k, ny = p.y - v[1] * k;
          ctx.strokeStyle = sp > 45 ? "rgba(255,200,120,.95)" : sp > 25 ? "rgba(255,255,255,.9)" : "rgba(170,220,255,.85)";
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(nx, ny); ctx.stroke();
          p.x = nx; p.y = ny;
        }
      }
      raf = requestAnimationFrame(frameFn);
    };
    raf = requestAnimationFrame(frameFn);
    window.addEventListener("resize", size);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", size); ctx.clearRect(0, 0, w, hh); };
  }, [particlesOn, idw, viewTick]);

  // City value pills on temp/wind (timeline values from grid, else current).
  useEffect(() => {
    const m = map.current; if (!m || !markers.current) return;
    markers.current.clearLayers();
    if (layer !== "temp" && layer !== "wind") return;
    const zoom = m.getZoom();
    const limit = zoom <= 4 ? 8 : zoom === 5 ? 14 : zoom === 6 ? 24 : zoom === 7 ? 48 : CITIES.length;
    const placed: { x: number; y: number }[] = [];
    CITIES.slice(0, limit).forEach((c, i) => {
      const cur = all?.[i]?.current;
      const v = layer === "temp"
        ? (mainGrid ? sampleVar(mainGrid, "temperature_2m", h, c.lat, c.lon) : null) ?? cur?.temperature_2m
        : (mainGrid ? sampleVar(mainGrid, "wind_speed_10m", h, c.lat, c.lon) : null) ?? cur?.wind_speed_10m;
      if (v == null) return;
      const pt = m.latLngToContainerPoint([c.lat, c.lon]);
      if (placed.some((p) => Math.abs(p.x - pt.x) < 52 && Math.abs(p.y - pt.y) < 26)) return;
      placed.push({ x: pt.x, y: pt.y });
      const dir = cur?.wind_direction_10m ?? 0;
      const html = layer === "temp"
        ? `<div style="background:rgba(11,18,32,.85);color:#fff;font-weight:700;font-size:12px;border-radius:999px;padding:2px 7px;box-shadow:0 1px 6px rgba(0,0,0,.45);white-space:nowrap">${Math.round(v)}°</div>`
        : `<div style="display:flex;align-items:center;gap:2px;background:rgba(11,18,32,.85);color:#e0f2fe;font-weight:700;font-size:11px;border-radius:999px;padding:2px 7px;box-shadow:0 1px 6px rgba(0,0,0,.45);white-space:nowrap"><span style="display:inline-block;transform:rotate(${(dir + 180) % 360}deg)">↑</span>${Math.round(v)}</div>`;
      const mk = L.marker([c.lat, c.lon], { icon: L.divIcon({ className: "", html, iconSize: undefined }) });
      mk.bindTooltip(`${c[lang]} · ${Math.round(v)}${layer === "temp" ? "°C" : " km/h"}`);
      if (onPick) mk.on("click", () => onPick(c.id));
      mk.addTo(markers.current!);
    });
    // North African capital/major-city value pills from the NA grid.
    if (mainGrid) NA_CITIES.forEach((c) => {
      const v = sampleVar(mainGrid, layer === "temp" ? "temperature_2m" : "wind_speed_10m", h, c.lat, c.lon);
      if (v == null) return;
      const pt = m.latLngToContainerPoint([c.lat, c.lon]);
      if (placed.some((p) => Math.abs(p.x - pt.x) < 52 && Math.abs(p.y - pt.y) < 26)) return;
      placed.push({ x: pt.x, y: pt.y });
      const html = `<div style="background:rgba(11,18,32,.85);color:#fff;font-weight:700;font-size:12px;border-radius:999px;padding:2px 7px;box-shadow:0 1px 6px rgba(0,0,0,.45);white-space:nowrap">${layer === "temp" ? `${Math.round(v)}°` : Math.round(v)}</div>`;
      const mk = L.marker([c.lat, c.lon], { icon: L.divIcon({ className: "", html, iconSize: undefined }) });
      mk.bindTooltip(`${c[lang]} · ${Math.round(v)}${layer === "temp" ? "°C" : " km/h"}`);
      mk.addTo(markers.current!);
    });
  }, [layer, all, mainGrid, h, lang, onPick, viewTick]);

  // Capital/major-city name labels across North Africa (always visible).
  useEffect(() => {
    const m = map.current; if (!m || !capitals.current) return;
    capitals.current.clearLayers();
    const zoom = m.getZoom();
    const placed: { x: number; y: number }[] = [];
    NA_CITIES.filter((c) => c.capital || zoom >= 5).forEach((c) => {
      const pt = m.latLngToContainerPoint([c.lat, c.lon]);
      if (placed.some((p) => Math.abs(p.x - pt.x) < 64 && Math.abs(p.y - pt.y) < 20)) return;
      placed.push({ x: pt.x, y: pt.y });
      const html = `<div style="transform:translate(-50%,6px);display:flex;flex-direction:column;align-items:center;pointer-events:none"><span style="width:${c.capital ? 7 : 5}px;height:${c.capital ? 7 : 5}px;border-radius:999px;background:#fff;border:2px solid rgba(11,18,32,.8);box-shadow:0 1px 4px rgba(0,0,0,.5)"></span><span style="margin-top:1px;font-size:${c.capital ? 12 : 11}px;font-weight:${c.capital ? 800 : 600};color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.85),0 0 6px rgba(0,0,0,.6);white-space:nowrap">${c[lang]}</span></div>`;
      L.marker([c.lat, c.lon], { icon: L.divIcon({ className: "", html, iconSize: [0, 0] }), interactive: false }).addTo(capitals.current!);
    });
  }, [lang, viewTick]);

  // Playback across layers.
  useEffect(() => {
    if (!playing) return;
    if (layer === "satellite") {
      const maxBack = satLive ? EUMET_FRAMES - 1 : 13;
      if (!satLive && !latest) return;
      const id = window.setInterval(() => setDayBack((v) => (v <= 0 ? maxBack : v - 1)), (satLive ? 650 : 1100) / speed);
      return () => window.clearInterval(id);
    }
    if (layer === "rain" && radarOn) {
      if (frames.length < 2) return;
      const id = window.setInterval(() => setFrame((v) => (v + 1) % frames.length), 700 / speed);
      return () => window.clearInterval(id);
    }
    if (!times.length) return;
    const id = window.setInterval(() => setHour((v) => {
      const cur = v ?? nowIdx, next = cur + 0.25 * speed;
      return next >= times.length - 1 ? 0 : next;
    }), 110);
    return () => window.clearInterval(id);
  }, [playing, layer, latest, satLive, radarOn, frames.length, times.length, speed, nowIdx]);

  const goNow = () => {
    if (layer === "satellite") setDayBack(0);
    else if (layer === "rain" && radarOn) setFrame(Math.max(0, frames.length - 1));
    else setHour(nowIdx);
  };
  const fullscreen = useCallback(() => {
    const el = wrapEl.current; if (!el) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else el.requestFullscreen?.().catch(() => {});
    setTimeout(() => map.current?.invalidateSize(), 350);
  }, []);

  // Clicked-point values (grid at timeline hour; city fallback outside grid).
  const pointVals = useMemo(() => {
    if (!point) return null;
    const get = (group: string, varName: string) => {
      const g = grids[group];
      return (g ? sampleVar(g, varName, h, point.lat, point.lon) : null) ?? idw(varName, point.lat, point.lon);
    };
    return {
      temp: get("main", "temperature_2m"), wind: get("main", "wind_speed_10m"), dir: get("main", "wind_direction_10m"),
      gusts: get("extra", "wind_gusts_10m"), rain: get("main", "precipitation"), clouds: get("main", "cloud_cover"),
      humidity: get("extra", "relative_humidity_2m"), pressure: get("extra", "pressure_msl"),
    };
  }, [point, grids, h, idw]);

  const chip = (id: LayerId, icon: React.ReactNode, label: string) => (
    <button key={id} type="button" onClick={() => { setLayer(id); setPlaying(false); }} data-on={layer === id}
      className="chip flex shrink-0 items-center gap-1.5 px-3 py-2 text-xs font-semibold backdrop-blur" style={layer === id ? { background: "rgba(14,165,233,.92)", color: "#fff" } : { background: "rgba(11,18,32,.72)", color: "#e2e8f0" }}>
      {icon}{label}
    </button>
  );
  const ctrl = "grid h-10 w-10 place-items-center rounded-full text-white shadow-lg backdrop-blur";
  const ctrlStyle = { background: "rgba(11,18,32,.78)" } as const;
  const validLabel = layer === "satellite"
    ? satLive && satFrameMs != null ? fmtUTC(satFrameMs / 1000) : date ? `${date} UTC` : "…"
    : layer === "rain" && radarOn
      ? frames[frame] ? fmtUTC(frames[frame].time) : "…"
      : times[Math.round(h)] ? `${times[Math.round(h)].replace("T", " ")} · ${h < nowIdx - 0.5 ? s.past : h > nowIdx + 0.5 ? s.forecast : s.now}` : "…";
  const sourceLine = layer === "satellite"
    ? satLive && satLatest != null
      ? `EUMETSAT · EUMETView · ${s.observed}: ${fmtUTC((satFrameMs ?? satLatest) / 1000)} · ${s.latest}: ${fmtUTC(satLatest / 1000)} · ${s.frequency}`
      : `NASA GIBS / EOSDIS · ${latest ? `${s.observed}: ${date ?? latest} UTC · ${s.latest}: ${latest} UTC` : s.loading}`
    : layer === "rain" && radarOn
      ? `RainViewer · ${s.radarAt}: ${frames[frame] ? fmtUTC(frames[frame].time) : "…"}`
      : `${s.model} · Open-Meteo${grid?.updatedAt ? ` · ${s.updated} ${fmtMorocco(grid.updatedAt)}` : ""}${grid && !grid.updatedAt && grid.fetchedAt ? ` · ${s.updated} ${fmtMorocco(grid.fetchedAt)}` : ""}`;
  const legend = def?.scale.length ? (
    <div className="flex items-center gap-2 text-[11px] font-semibold text-white/85" dir="ltr">
      <span>{def.legendMin}{def.unit}</span>
      <span className="h-2 min-w-20 flex-1 rounded-full" style={{ background: `linear-gradient(90deg, ${def.scale.map(([v, c]) => `${c} ${((v - def.legendMin) / (def.legendMax - def.legendMin)) * 100}%`).join(",")})` }} />
      <span>{def.legendMax}{def.unit}</span>
    </div>
  ) : null;

  return (
    <div ref={wrapEl} className="glass relative overflow-hidden !rounded-3xl" dir="ltr">
      <div ref={mapEl} className="h-[540px] w-full sm:h-[640px]" style={{ background: "#dbeafe" }} />
      <canvas ref={fieldCv} className="pointer-events-none absolute inset-0 z-[450] h-full w-full" aria-hidden />
      <canvas ref={partCv} className="pointer-events-none absolute inset-0 z-[460] h-full w-full" aria-hidden />
      {/* Layer chips */}
      <div className="absolute start-3 top-3 z-[700] flex max-w-[calc(100%-76px)] gap-1.5 overflow-x-auto pb-1" dir={lang === "ar" ? "rtl" : "ltr"}>
        {chip("satellite", <Satellite size={14} />, s.satellite)}
        {chip("wind", <Wind size={14} />, s.wind)}
        {chip("rain", <CloudRain size={14} />, s.rain)}
        {chip("temp", <Thermometer size={14} />, s.temp)}
        {chip("clouds", <Cloud size={14} />, s.clouds)}
        {chip("snow", <Snowflake size={14} />, s.snow)}
        {chip("pressure", <Gauge size={14} />, s.pressure)}
        {chip("humidity", <Droplets size={14} />, s.humidity)}
        {chip("gusts", <Tornado size={14} />, s.gusts)}
        {layer === "satellite" && (
          <button type="button" onClick={() => setNight((v) => !v)} className="chip flex shrink-0 items-center gap-1.5 px-3 py-2 text-xs font-semibold backdrop-blur" style={{ background: "rgba(11,18,32,.72)", color: "#fde68a" }}>
            {night ? <Moon size={14} /> : <Sun size={14} />}{night ? s.night : s.day}
          </button>
        )}
        {layer === "rain" && (
          <button type="button" onClick={() => setRadarOn((v) => !v)} className="chip flex shrink-0 items-center gap-1.5 px-3 py-2 text-xs font-semibold backdrop-blur" style={radarOn ? { background: "rgba(14,165,233,.92)", color: "#fff" } : { background: "rgba(11,18,32,.72)", color: "#e2e8f0" }}>
            {s.radar}
          </button>
        )}
      </div>
      {/* Zoom / fullscreen / locate / particles */}
      <div className="absolute end-3 top-3 z-[700] flex flex-col gap-2">
        <button type="button" aria-label={t.zoomIn} className={ctrl} style={ctrlStyle} onClick={() => map.current?.zoomIn()}><Plus size={18} /></button>
        <button type="button" aria-label={t.zoomOut} className={ctrl} style={ctrlStyle} onClick={() => map.current?.zoomOut()}><Minus size={18} /></button>
        <button type="button" aria-label="Fullscreen" className={ctrl} style={ctrlStyle} onClick={fullscreen}><Maximize size={17} /></button>
        <button type="button" aria-label={s.northAfrica} title={s.northAfrica} className={ctrl} style={ctrlStyle} onClick={() => map.current?.fitBounds(NA_BOUNDS)}><LocateFixed size={17} /></button>
        <button type="button" aria-label={s.morocco} title={s.morocco} className={`${ctrl} text-[11px] font-extrabold`} style={ctrlStyle} onClick={() => map.current?.fitBounds(MOROCCO_BOUNDS)}>MA</button>
        <button type="button" aria-label={t.toggleWind} aria-pressed={particlesOn} className={ctrl} style={particlesOn ? { background: "rgba(14,165,233,.92)" } : ctrlStyle} onClick={() => setParticlesOn((v) => !v)}><Wind size={17} /></button>
      </div>
      {/* Clicked point values */}
      {point && pointVals && (
        <div className="absolute start-3 top-16 z-[700] max-w-[240px] rounded-2xl p-3 text-xs text-white shadow-xl backdrop-blur" style={{ background: "rgba(11,18,32,.88)" }} dir={lang === "ar" ? "rtl" : "ltr"}>
          <div className="flex items-start justify-between gap-3">
            <strong dir="ltr">{point.lat.toFixed(2)}°, {point.lon.toFixed(2)}°</strong>
            <button type="button" aria-label={t.close} onClick={() => setPoint(null)}><X size={14} /></button>
          </div>
          <ul className="mt-1.5 space-y-0.5 text-white/85">
            {pointVals.temp != null && <li>{s.temp}: <b>{pointVals.temp.toFixed(1)}°C</b></li>}
            {pointVals.wind != null && <li>{s.wind}: <b>{Math.round(pointVals.wind)} km/h</b>{pointVals.dir != null ? ` · ${Math.round(pointVals.dir)}°` : ""}{pointVals.gusts != null ? ` · ${s.gusts} ${Math.round(pointVals.gusts)}` : ""}</li>}
            {pointVals.rain != null && <li>{s.rain}: <b>{pointVals.rain.toFixed(1)} mm</b></li>}
            {pointVals.clouds != null && <li>{s.clouds}: <b>{Math.round(pointVals.clouds)}%</b></li>}
            {pointVals.humidity != null && <li>{s.humidity}: <b>{Math.round(pointVals.humidity)}%</b></li>}
            {pointVals.pressure != null && <li>{s.pressure}: <b>{Math.round(pointVals.pressure)} hPa</b></li>}
          </ul>
        </div>
      )}
      {/* Honest error / unavailable + retry, never silent black */}
      {((layer === "satellite" && probeFail) || layerUnavailable || (layer === "rain" && radarOn && radarFail)) && (
        <div className="absolute inset-x-3 top-1/2 z-[700] mx-auto max-w-sm -translate-y-1/2 rounded-2xl p-4 text-center text-sm text-white shadow-xl" style={{ background: "rgba(11,18,32,.88)" }} dir={lang === "ar" ? "rtl" : "ltr"}>
          <p>{layerUnavailable ? s.unavailable : s.err}</p>
          <button type="button" className="chip mx-auto mt-3 flex items-center gap-2 px-4 py-2 text-xs" onClick={() => { setGridErr({}); setRetryTick((v) => v + 1); }}><RefreshCw size={14} />{s.retry}</button>
        </div>
      )}
      {/* Bottom timeline + legend + source */}
      <div className="absolute inset-x-0 bottom-0 z-[700] px-3 pb-3" dir={lang === "ar" ? "rtl" : "ltr"}>
        <div className="rounded-2xl px-3 py-2.5 text-white shadow-xl backdrop-blur" style={{ background: "rgba(11,18,32,.82)" }}>
          <div className="flex items-center gap-2.5">
            <button type="button" aria-label={playing ? s.pause : s.play} onClick={() => setPlaying((v) => !v)}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-white" style={{ background: "rgba(14,165,233,.95)" }}>
              {playing ? <Pause size={17} /> : <Play size={17} />}
            </button>
            <button type="button" onClick={goNow} className="chip shrink-0 px-3 py-2 text-xs font-semibold" style={{ background: "rgba(255,255,255,.14)", color: "#fff" }}>{s.now}</button>
            {layer === "satellite" ? (
              <input aria-label={s.imagery} type="range" min={0} max={satLive ? EUMET_FRAMES - 1 : 13} step={1} value={(satLive ? EUMET_FRAMES - 1 : 13) - dayBack} disabled={!satLive && !latest}
                onChange={(e) => setDayBack((satLive ? EUMET_FRAMES - 1 : 13) - Number(e.target.value))} className="min-w-0 flex-1" dir="ltr" />
            ) : layer === "rain" && radarOn ? (
              <input aria-label={s.radarAt} type="range" min={0} max={Math.max(0, frames.length - 1)} value={Math.min(frame, Math.max(0, frames.length - 1))}
                onChange={(e) => setFrame(Number(e.target.value))} className="min-w-0 flex-1" disabled={!frames.length} dir="ltr" />
            ) : (
              <input aria-label={s.forecast} type="range" min={0} max={Math.max(0, times.length - 1)} step={0.25} value={h}
                onChange={(e) => setHour(Number(e.target.value))} className="min-w-0 flex-1" disabled={!times.length} dir="ltr" />
            )}
            <span className="hidden shrink-0 gap-1 sm:flex" dir="ltr">
              {[0.5, 1, 2, 4].map((v) => (
                <button key={v} type="button" onClick={() => setSpeed(v)} className="rounded-full px-2 py-1 text-[11px] font-bold" style={speed === v ? { background: "rgba(14,165,233,.95)", color: "#fff" } : { background: "rgba(255,255,255,.12)", color: "#e2e8f0" }}>{v}×</button>
              ))}
            </span>
            <span className="shrink-0 text-xs font-semibold" dir="ltr">{validLabel}</span>
          </div>
          {legend && <div className="mt-2">{legend}</div>}
          <p className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 text-[11px] text-white/65">
            <span>{sourceLine}</span>
            <span>{s.tap}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
