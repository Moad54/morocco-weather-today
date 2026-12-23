"use client";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import Link from "next/link";
import {
  ArrowLeft, ChevronLeft, ChevronRight, Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow,
  Droplets, Gauge, Layers, LocateFixed, Minus, Pause, Play, Plus, Radar, Satellite, Search,
  Snowflake, Thermometer, Waves, Wind,
} from "lucide-react";
import { CITIES, cityName } from "@/lib/cities";
import { Dict, Lang } from "@/lib/i18n";
import { num, weekday } from "@/lib/format";
import { LAYERS, LayerId, MODELS, ModelId, colorAt, cssColor, layerDef } from "@/lib/layers";
import { GridData, fetchGrid, nowIndex, sampleVar, sampleWindUV } from "@/lib/grid";
import { LangSwitch } from "./LangSwitch";
import { ESRI_ATTRIBUTION, ESRI_DARK_BASE, ESRI_DARK_REF, OSM_ATTRIBUTION, OSM_TILES } from "@/lib/basemaps";
import { LocationPanel, Pt } from "./LocationPanel";
import { nightAlpha, subsolarPoint } from "@/lib/sun";

const ICONS: Record<LayerId, ReactNode> = {
  temp: <Thermometer size={17} />, feels: <Thermometer size={17} />, rain: <CloudRain size={17} />,
  snow: <CloudSnow size={17} />, wind: <Wind size={17} />, gusts: <Wind size={17} />,
  pressure: <Gauge size={17} />, clouds: <Cloud size={17} />, humidity: <Droplets size={17} />,
  fog: <CloudFog size={17} />, snowdepth: <Snowflake size={17} />, waves: <Waves size={17} />,
  dust: <CloudFog size={17} />, satellite: <Satellite size={17} />, radar: <Radar size={17} />,
  freezing: <Snowflake size={17} />, storm: <CloudLightning size={17} />,
};

type SatKind = "true" | "ir" | "wv";
const SAT: Record<SatKind, { layer: string; ext: string; max: number }> = {
  true: { layer: "MODIS_Terra_CorrectedReflectance_TrueColor", ext: "jpg", max: 9 },
  ir: { layer: "MODIS_Aqua_Brightness_Temp_Band31_Day", ext: "png", max: 7 },
  wv: { layer: "MODIS_Aqua_Water_Vapor_5km_Day", ext: "png", max: 6 },
};
const gibsUrl = (k: SatKind, date: string) =>
  `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${SAT[k].layer}/default/${date}/GoogleMapsCompatible_Level${SAT[k].max}/{z}/{y}/{x}.${SAT[k].ext}`;

/** Find the most recent date (up to 21 days back) for which GIBS actually has imagery. */
function probeSatDate(kind: SatKind): Promise<string | null> {
  return new Promise((resolve) => {
    let back = 1;
    const tryNext = () => {
      if (back > 21) return resolve(null);
      const d = new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
      const img = new Image();
      img.onload = () => resolve(d);
      img.onerror = () => { back += 1; tryNext(); };
      img.src = gibsUrl(kind, d).replace("{z}", "5").replace("{y}", "12").replace("{x}", "15");
    };
    tryNext();
  });
}

/** Hourly marine/air grid over the same bbox, fetched directly from Open-Meteo (keyless, CORS-enabled). */
async function fetchAuxGrid(source: "marine" | "air", varName: string, signal: AbortSignal): Promise<GridData> {
  const G = { lat0: 20, lat1: 36.5, lon0: -18, lon1: 0, nLat: 14, nLon: 15 };
  const latitude: string[] = [], longitude: string[] = [];
  for (let r = 0; r < G.nLat; r++) for (let c = 0; c < G.nLon; c++) {
    latitude.push((G.lat1 - ((G.lat1 - G.lat0) * r) / (G.nLat - 1)).toFixed(3));
    longitude.push((G.lon0 + ((G.lon1 - G.lon0) * c) / (G.nLon - 1)).toFixed(3));
  }
  const host = source === "marine" ? "marine-api" : "air-quality-api";
  const path = source === "marine" ? "marine" : "air-quality";
  const p = new URLSearchParams({ latitude: latitude.join(","), longitude: longitude.join(","), hourly: varName, forecast_days: "4", past_days: "1", timezone: "Africa/Casablanca" });
  const r = await fetch(`https://${host}.open-meteo.com/v1/${path}?${p}`, { signal });
  if (!r.ok) throw new Error("aux");
  const j: unknown = await r.json();
  const rows = (Array.isArray(j) ? j : [j]) as { hourly?: Record<string, (number | null)[] | string[]> }[];
  if (rows.length !== latitude.length || !rows[0]?.hourly?.time) throw new Error("aux shape");
  const times = rows[0].hourly!.time as string[];
  const series = times.map((_, h) => rows.map((x) => {
    const a = x.hourly?.[varName] as (number | null)[] | undefined;
    const v = a ? a[h] : null;
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  }));
  return { model: source, group: source, ...G, times, vars: { [varName]: series }, fetchedAt: Date.now() };
}

interface Hit { name: string; sub?: string; lat: number; lon: number }

export default function WindyMap({ lang, t, onLang, embedded = false }: { lang: Lang; t: Dict; onLang: (l: Lang) => void; embedded?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const fieldCv = useRef<HTMLCanvasElement>(null);
  const partCv = useRef<HTMLCanvasElement>(null);
  const nightCv = useRef<HTMLCanvasElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const marker = useRef<maplibregl.Marker | null>(null);
  const cityMarkers = useRef<maplibregl.Marker[]>([]);
  const grids = useRef(new Map<string, GridData>());
  const stateRef = useRef({ layer: "temp" as LayerId, hour: 0, model: "best_match" as ModelId, particles: true });
  const timesRef = useRef<string[]>([]);

  const [layer, setLayer] = useState<LayerId>("temp");
  const [model, setModel] = useState<ModelId>("best_match");
  const [hour, setHour] = useState(0);
  const [nowH, setNowH] = useState(0);
  const [times, setTimes] = useState<string[]>([]);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [particlesOn, setParticlesOn] = useState(true);
  const [pt, setPt] = useState<Pt | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [satKind, setSatKind] = useState<SatKind>("true");
  const [satDate, setSatDate] = useState<string | null>(null);
  const [radarTime, setRadarTime] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [centerVal, setCenterVal] = useState<number | null>(null);
  const [, setGridTick] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);

  stateRef.current = { layer, hour, model, particles: particlesOn };
  const def = layerDef(layer);
  const maxHour = Math.max(nowH, times.length - 1);

  const gridFor = useCallback((l: LayerId, m: ModelId): GridData | null => {
    const d = layerDef(l);
    if (d.source === "grid" && d.group) return grids.current.get(`${m}:${d.group}`) ?? null;
    if (d.source === "marine" || d.source === "air") return grids.current.get(d.source) ?? null;
    return null;
  }, []);

  const ensureGrid = useCallback(async (l: LayerId, m: ModelId, force = false) => {
    const d = layerDef(l);
    try {
      if (d.source === "grid" && d.group) {
        const key = `${m}:${d.group}`;
        if (force || !grids.current.has(key)) {
          let g: GridData | null = null;
          for (let attempt = 0; attempt < 3 && !g; attempt++) {
            try { g = await fetchGrid(m, d.group); }
            catch { if (attempt < 2) await new Promise((r) => setTimeout(r, 1500 * (attempt + 1))); }
          }
          if (!g) throw new Error("grid");
          grids.current.set(key, g);
          if (d.group === "main") {
            const prevValid = timesRef.current[Math.round(stateRef.current.hour)];
            setTimes(g.times); timesRef.current = g.times;
            const n = nowIndex(g); setNowH(n);
            setHour((h) => {
              if (!prevValid) return n;
              const i = g.times.indexOf(prevValid);
              return i >= 0 ? i + (h - Math.round(h)) : n;
            });
          }
        }
      } else if (d.source === "marine" || d.source === "air") {
        if (force || !grids.current.has(d.source)) {
          const ac = new AbortController();
          const g = await fetchAuxGrid(d.source, d.var!, ac.signal);
          grids.current.set(d.source, g);
        }
      }
      setErr("");
    } catch {
      setErr(t.dataUnavailable);
    } finally {
      setLoading(false);
      setGridTick((n) => n + 1);
    }
  }, [t.dataUnavailable]);

  // Map init
  useEffect(() => {
    if (!el.current || map.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: el.current,
        center: [-7.5, 31.8], zoom: 5.4, minZoom: 3, maxZoom: 12,
        attributionControl: { compact: true },
        style: {
          version: 8,
          sources: {
            base: { type: "raster", tiles: [ESRI_DARK_BASE], tileSize: 256, maxzoom: 16, attribution: ESRI_ATTRIBUTION },
            "base-ref": { type: "raster", tiles: [ESRI_DARK_REF], tileSize: 256, maxzoom: 16 },
          },
          layers: [
            { id: "base", type: "raster", source: "base" },
            { id: "base-ref", type: "raster", source: "base-ref" },
          ],
        },
      });
    } catch {
      setErr(t.mapFail);
      return;
    }
    // If Esri tiles fail on this network/device, fall back once to plain OSM raster tiles.
    let fellBack = false;
    m.on("error", (e) => {
      const msg = String((e as { error?: { message?: string } }).error?.message ?? "");
      if (fellBack || !/tile|ajax|fetch|network/i.test(msg)) return;
      fellBack = true;
      try {
        for (const id of ["base-ref", "base"]) { if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(id)) m.removeSource(id); }
        m.addSource("base", { type: "raster", tiles: [OSM_TILES], tileSize: 256, attribution: OSM_ATTRIBUTION });
        m.addLayer({ id: "base", type: "raster", source: "base" }, m.getStyle().layers[0]?.id);
        setErr(t.basemapFb);
      } catch { /* keep dark background + honest banner */ }
    });
    m.on("load", () => { m.resize(); if (embedded) m.fitBounds([[-17.2, 27.4], [-0.8, 36.2]], { padding: 12, duration: 0 }); });
    m.on("click", (e) => setPt({ lat: e.lngLat.lat, lon: e.lngLat.lng }));
    map.current = m;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setParticlesOn(false);
    return () => { m.remove(); map.current = null; };
  }, []);

  // Initial + layer/model data
  useEffect(() => { setLoading(true); ensureGrid("temp", model); }, [model, ensureGrid]);
  useEffect(() => { ensureGrid(layer, model); }, [layer, model, ensureGrid]);
  useEffect(() => { ensureGrid("wind", model); }, [model, ensureGrid]);

  // Auto-refresh data every 20 minutes while the tab is visible (server cache keeps upstream calls low).
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      ensureGrid("temp", stateRef.current.model, true);
      ensureGrid(stateRef.current.layer, stateRef.current.model, true);
      setRefreshTick((n) => n + 1);
    }, 20 * 60 * 1000);
    return () => clearInterval(id);
  }, [ensureGrid]);

  // Satellite / radar raster layers inside MapLibre
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const apply = () => {
      for (const id of ["sat", "radar"]) {
        if (m.getLayer(id)) m.removeLayer(id);
        if (m.getSource(id)) m.removeSource(id);
      }
      if (layer === "satellite" && satDate) {
        m.addSource("sat", { type: "raster", tiles: [gibsUrl(satKind, satDate)], tileSize: 256, maxzoom: SAT[satKind].max, attribution: "Imagery courtesy NASA GIBS / EOSDIS" });
        m.addLayer({ id: "sat", type: "raster", source: "sat", paint: { "raster-opacity": 0.92 } });
      }
      if (layer === "radar" && radarPath.current) {
        m.addSource("radar", { type: "raster", tiles: [`https://tilecache.rainviewer.com${radarPath.current}/256/{z}/{x}/{y}/2/1_1.png`], tileSize: 256, maxzoom: 7, attribution: "Weather data by RainViewer" });
        m.addLayer({ id: "radar", type: "raster", source: "radar", paint: { "raster-opacity": 0.78 } });
      }
    };
    if (m.loaded()) apply(); else m.once("load", apply);
  }, [layer, satKind, satDate, radarTime]);

  const radarPath = useRef<string | null>(null);
  useEffect(() => {
    if (layer === "satellite") {
      setSatDate(null);
      probeSatDate(satKind).then((d) => { setSatDate(d); if (!d) setErr(t.dataUnavailable); });
    }
    if (layer === "radar") {
      fetch("https://api.rainviewer.com/public/weather-maps.json")
        .then((r) => { if (!r.ok) throw new Error("rv"); return r.json(); })
        .then((j: { radar?: { past?: { time: number; path: string }[] } }) => {
          const frames = j.radar?.past ?? [];
          const last = frames[frames.length - 1];
          if (!last) throw new Error("rv empty");
          radarPath.current = last.path;
          setRadarTime(last.time);
        })
        .catch(() => setErr(t.radarErr));
    }
  }, [layer, satKind, t.dataUnavailable, t.radarErr, refreshTick]);

  // Color field overlay
  const drawField = useCallback(() => {
    const m = map.current, cv = fieldCv.current;
    if (!m || !cv) return;
    const { layer: l, hour: h, model: md } = stateRef.current;
    const d = layerDef(l);
    const rect = m.getContainer().getBoundingClientRect();
    if (cv.width !== Math.round(rect.width) || cv.height !== Math.round(rect.height)) {
      cv.width = Math.round(rect.width); cv.height = Math.round(rect.height);
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    const g = gridFor(l, md);
    if (!g || !d.var || !d.scale.length) { setCenterVal(null); return; }
    const off = document.createElement("canvas");
    const OW = 320, OH = 240;
    off.width = OW; off.height = OH;
    const octx = off.getContext("2d")!;
    const img = octx.createImageData(OW, OH);
    for (let j = 0; j < OH; j++) {
      const lat = g.lat1 - ((g.lat1 - g.lat0) * j) / (OH - 1);
      for (let i = 0; i < OW; i++) {
        const lon = g.lon0 + ((g.lon1 - g.lon0) * i) / (OW - 1);
        const v = sampleVar(g, d.var, h, lat, lon);
        if (v == null) continue;
        const [r, gg, b, a] = colorAt(d.scale, v);
        const k = (j * OW + i) * 4;
        img.data[k] = r; img.data[k + 1] = gg; img.data[k + 2] = b; img.data[k + 3] = a;
      }
    }
    octx.putImageData(img, 0, 0);
    const nw = m.project([g.lon0, g.lat1]), se = m.project([g.lon1, g.lat0]);
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = l === "clouds" || l === "fog" ? 0.95 : 0.8;
    ctx.drawImage(off, nw.x, nw.y, se.x - nw.x, se.y - nw.y);
    ctx.globalAlpha = 1;
    const c = m.getCenter();
    setCenterVal(sampleVar(g, d.var, h, c.lat, c.lng));
  }, [gridFor]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    let raf = 0;
    const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(drawField); };
    redraw();
    m.on("move", redraw); m.on("resize", redraw);
    return () => { m.off("move", redraw); m.off("resize", redraw); cancelAnimationFrame(raf); };
  }, [drawField, layer, hour, model, loading]);

  // Day/night terminator shading from real solar position at the timeline's valid time
  const drawNight = useCallback(() => {
    const m = map.current, cv = nightCv.current;
    if (!m || !cv) return;
    const rect = m.getContainer().getBoundingClientRect();
    if (cv.width !== Math.round(rect.width) || cv.height !== Math.round(rect.height)) {
      cv.width = Math.round(rect.width); cv.height = Math.round(rect.height);
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const iso = timesRef.current[Math.max(0, Math.min(timesRef.current.length - 1, Math.round(stateRef.current.hour)))];
    const when = iso ? new Date(`${iso}:00+01:00`) : new Date(); // grid times are Africa/Casablanca (UTC+1)
    const sub = subsolarPoint(when);
    const maxA = stateRef.current.layer === "satellite" ? 0.55 : 0.34;
    const OW = 200, OH = 150;
    const off = document.createElement("canvas"); off.width = OW; off.height = OH;
    const octx = off.getContext("2d")!;
    const img = octx.createImageData(OW, OH);
    for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) {
      const ll = m.unproject([(i / (OW - 1)) * cv.width, (j / (OH - 1)) * cv.height]);
      const a = nightAlpha(ll.lat, ll.lng, sub) * maxA;
      if (a <= 0.003) continue;
      const k = (j * OW + i) * 4;
      img.data[k] = 2; img.data[k + 1] = 6; img.data[k + 2] = 26; img.data[k + 3] = Math.round(a * 255);
    }
    octx.putImageData(img, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, 0, 0, cv.width, cv.height);
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    let raf = 0;
    const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(drawNight); };
    redraw();
    m.on("move", redraw); m.on("resize", redraw);
    return () => { m.off("move", redraw); m.off("resize", redraw); cancelAnimationFrame(raf); };
  }, [drawNight, layer, hour, times, loading]);

  // Wind particles
  useEffect(() => {
    const m = map.current, cv = partCv.current;
    if (!m || !cv || !particlesOn) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const count = window.innerWidth < 640 ? 800 : 1500;
    const ps = Array.from({ length: count }, () => ({ x: 0, y: 0, age: 0, max: 0 }));
    let w = 0, h = 0, raf = 0;
    const respawn = (p: (typeof ps)[number]) => { p.x = Math.random() * w; p.y = Math.random() * h; p.age = 0; p.max = 50 + Math.random() * 90; };
    const size = () => { const r = m.getContainer().getBoundingClientRect(); w = cv.width = Math.round(r.width); h = cv.height = Math.round(r.height); ps.forEach(respawn); };
    size();
    const frame = () => {
      const g = grids.current.get(`${stateRef.current.model}:main`);
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0,.08)"; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
      ctx.lineWidth = 1.3; ctx.lineCap = "round";
      if (g) {
        const k = 0.045 * Math.pow(2, (m.getZoom() - 5) * 0.55);
        for (const p of ps) {
          const ll = m.unproject([p.x, p.y]);
          const v = sampleWindUV(g, stateRef.current.hour, ll.lat, ll.lng);
          if (!v || ++p.age > p.max) { respawn(p); continue; }
          const sp = Math.hypot(v[0], v[1]);
          const nx = p.x + v[0] * k, ny = p.y - v[1] * k;
          ctx.strokeStyle = sp > 45 ? "rgba(255,200,120,.9)" : sp > 25 ? "rgba(255,255,255,.85)" : "rgba(170,220,255,.8)";
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(nx, ny); ctx.stroke();
          p.x = nx; p.y = ny;
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    m.on("resize", size);
    return () => { cancelAnimationFrame(raf); m.off("resize", size); ctx.clearRect(0, 0, w, h); };
  }, [particlesOn, loading]);

  // City markers with live (timeline) temperature
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const build = () => {
      cityMarkers.current.forEach((mk) => mk.remove());
      cityMarkers.current = [];
      const g = grids.current.get(`${model}:main`);
      const zoom = m.getZoom();
      const rect = m.getContainer().getBoundingClientRect();
      const placed: { x: number; y: number; w: number; h: number }[] = [];
      CITIES.forEach((c, i) => {
        if (zoom < 5.6 && i >= 21) return;
        // Collision-aware declutter: major cities first (list order); hide labels
        // that would overlap an already-placed one or clip at the map edges.
        const pt2 = m.project([c.lon, c.lat]);
        const w = zoom >= 5.6 ? 118 : 52, h = 26;
        if (pt2.x < 34 || pt2.y < 20 || pt2.x > rect.width - 34 || pt2.y > rect.height - 20) return;
        if (placed.some((b) => Math.abs(b.x - pt2.x) < (b.w + w) / 2 && Math.abs(b.y - pt2.y) < (b.h + h) / 2)) return;
        placed.push({ x: pt2.x, y: pt2.y, w, h });
        const temp = g ? sampleVar(g, "temperature_2m", hour, c.lat, c.lon) : null;
        const div = document.createElement("div");
        div.className = "pin";
        div.innerHTML = `<b dir="ltr">${temp == null ? "–" : `${Math.round(temp)}°`}</b>${zoom >= 5.6 ? `<span class="pin-name">${cityName(c, lang)}</span>` : ""}`;
        div.style.cursor = "pointer";
        div.addEventListener("click", (e) => { e.stopPropagation(); setPt({ lat: c.lat, lon: c.lon, label: cityName(c, lang) }); });
        cityMarkers.current.push(new maplibregl.Marker({ element: div }).setLngLat([c.lon, c.lat]).addTo(m));
      });
    };
    build();
    m.on("zoomend", build); m.on("moveend", build);
    return () => { m.off("zoomend", build); m.off("moveend", build); };
  }, [hour, model, lang, loading]);

  // Selected point marker
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    marker.current?.remove(); marker.current = null;
    if (pt) {
      const div = document.createElement("div");
      div.style.cssText = "width:16px;height:16px;border-radius:50%;background:#2f8bff;border:2px solid #8ec5ff;box-shadow:0 0 14px #2f8bff";
      marker.current = new maplibregl.Marker({ element: div }).setLngLat([pt.lon, pt.lat]).addTo(m);
    }
  }, [pt]);

  // Timeline playback
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const step = (now: number) => {
      const dt = (now - last) / 1000; last = now;
      setHour((h) => {
        const next = h + dt * speed * 1.25;
        return next > maxHour ? 0 : next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, maxHour, nowH]);

  // Search: local Moroccan cities + Open-Meteo geocoding (global)
  useEffect(() => {
    const s = q.trim();
    if (s.length < 2) { setHits([]); return; }
    const local: Hit[] = CITIES
      .filter((c) => [c.en, c.fr, c.ar].some((n) => n.toLowerCase().includes(s.toLowerCase())))
      .slice(0, 5)
      .map((c) => ({ name: cityName(c, lang), sub: t.morocco, lat: c.lat, lon: c.lon }));
    setHits(local);
    const ac = new AbortController();
    const id = setTimeout(() => {
      fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(s)}&count=6&language=${lang}&format=json`, { signal: ac.signal })
        .then((r) => { if (!r.ok) throw new Error("geo"); return r.json(); })
        .then((j: { results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[] }) => {
          const remote = (j.results ?? []).map((x) => ({ name: x.name, sub: [x.admin1, x.country].filter(Boolean).join(", "), lat: x.latitude, lon: x.longitude }));
          const seen = new Set(local.map((h) => `${h.lat.toFixed(2)},${h.lon.toFixed(2)}`));
          setHits([...local, ...remote.filter((h) => !seen.has(`${h.lat.toFixed(2)},${h.lon.toFixed(2)}`))].slice(0, 8));
        })
        .catch(() => {});
    }, 300);
    return () => { clearTimeout(id); ac.abort(); };
  }, [q, lang, t.morocco]);

  const go = (lat: number, lon: number, label?: string) => {
    map.current?.flyTo({ center: [lon, lat], zoom: Math.max(map.current.getZoom(), 8), duration: 1200 });
    setPt({ lat, lon, label }); setSearchOpen(false); setQ("");
  };
  const locate = () => {
    if (!navigator.geolocation) { setErr(t.locateUnsupported); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => go(p.coords.latitude, p.coords.longitude, t.you),
      () => setErr(t.locateDenied), { timeout: 10000 },
    );
  };

  const validLabel = useMemo(() => {
    if (!times.length) return "";
    const i = Math.max(0, Math.min(times.length - 1, Math.round(hour)));
    const iso = times[i];
    return `${weekday(lang, iso, "long")} ${iso.slice(8, 10)}/${iso.slice(5, 7)} · ${iso.slice(11, 16)}`;
  }, [times, hour, lang]);

  const legendGradient = def.scale.length
    ? `linear-gradient(90deg, ${def.scale.map(([v]) => cssColor(def.scale, v)).join(", ")})`
    : "";
  const modelDef = MODELS.find((m) => m.id === model)!;

  const layerButtons = (
    <div className="grid grid-cols-2 gap-1.5">
      {LAYERS.map((l) => (
        <button key={l.id} type="button" data-on={layer === l.id} aria-pressed={layer === l.id}
          onClick={() => { setLayer(l.id); setMenuOpen(false); }}
          className="chip flex items-center gap-2 px-3 py-2 text-start text-[13px]">
          <span className="shrink-0">{ICONS[l.id]}</span><span className="truncate">{t.layers[l.id]}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className={embedded ? "relative h-[600px] overflow-hidden rounded-[1.75rem] bg-[#0b1220] sm:h-[640px]" : "absolute inset-0 overflow-hidden bg-[#0b1220]"}>
      <div ref={el} className="absolute inset-0" dir="ltr" />
      <canvas ref={fieldCv} className="pointer-events-none absolute inset-0 z-[5]" aria-hidden />
      <canvas ref={nightCv} className="pointer-events-none absolute inset-0 z-[6]" aria-hidden title={t.nightShade} />
      <canvas ref={partCv} className="pointer-events-none absolute inset-0 z-[7]" aria-hidden />

      {embedded && (
        <div className="absolute inset-x-3 top-3 z-10 flex items-center justify-between gap-2">
          <span className="glass !rounded-full px-4 py-2 text-sm font-semibold">{t.weatherMap} · Windy</span>
          <Link href="/map" className="glass !rounded-full px-4 py-2 text-sm">{t.viewWide} ✨</Link>
        </div>
      )}
      {/* Top bar: back, search, language */}
      {!embedded && (<div className="absolute inset-x-3 top-[calc(env(safe-area-inset-top,0px)+12px)] z-10 flex items-center gap-2">
        <Link href="/" aria-label={t.back} className="glass grid h-12 w-12 shrink-0 place-items-center !rounded-full"><ArrowLeft size={18} className="rtl:rotate-180" /></Link>
        <div className="relative max-w-md flex-1">
          <Search size={16} className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-white/50" />
          <input value={q} onChange={(e) => { setQ(e.target.value); setSearchOpen(true); }} onFocus={() => setSearchOpen(true)}
            placeholder={t.searchGlobal} aria-label={t.searchGlobal}
            className="glass h-12 w-full !rounded-full pe-4 ps-10 text-sm outline-none placeholder:text-white/40 focus-visible:ring-2 focus-visible:ring-volt" />
          {searchOpen && q.trim().length >= 2 && (
            <ul className="glass absolute mt-2 max-h-72 w-full overflow-auto !rounded-2xl p-1">
              {hits.length === 0 && <li className="px-4 py-3 text-sm text-white/60">{t.noMatch}</li>}
              {hits.map((h) => (
                <li key={`${h.lat},${h.lon},${h.name}`}>
                  <button type="button" onClick={() => go(h.lat, h.lon, h.sub ? `${h.name}, ${h.sub}` : h.name)}
                    className="w-full rounded-xl px-3 py-2 text-start text-sm hover:bg-white/10">
                    {h.name}{h.sub && <span className="text-white/50"> · {h.sub}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <LangSwitch lang={lang} onLang={onLang} label={t.language} />
      </div>)}

      {/* Status / value chip */}
      <div className={`glass absolute start-3 ${embedded ? "top-[60px]" : "top-[calc(env(safe-area-inset-top,0px)+72px)]"} z-10 max-w-[calc(100%-1.5rem)] !rounded-full px-4 py-1.5 text-[11px] text-white/80`} role="status">
        {loading ? t.loading : err ? (
          <span className="text-orange-300">{err}{" "}
            <button type="button" className="underline" onClick={() => { setLoading(true); ensureGrid("temp", model, true); ensureGrid(layer, model, true); }}>{t.retry}</button>
          </span>
        ) : (
          <>
            <b>{t.layers[layer]}</b>
            {centerVal != null && def.var && <span dir="ltr"> · {num(lang, centerVal, def.decimals)} {def.unit}</span>}
            {layer === "satellite" && satDate && <span> · {t.satDate}: <span dir="ltr">{satDate}</span></span>}
            {layer === "radar" && radarTime && <span> · <span dir="ltr">{new Date(radarTime * 1000).toLocaleTimeString(lang === "ar" ? "ar-MA" : lang === "fr" ? "fr-FR" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Casablanca" })}</span></span>}
            {def.source === "grid" && <span> · {modelDef.label} ({modelDef.res})</span>}
            {(() => { const g = gridFor(layer, model); return g?.fetchedAt ? (
              <span> · {t.updated} <span dir="ltr">{new Date(g.fetchedAt).toLocaleTimeString(lang === "ar" ? "ar-MA" : lang === "fr" ? "fr-FR" : "en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Casablanca" })}</span> {t.moroccoTime}</span>
            ) : null; })()}
          </>
        )}
      </div>

      {/* Layer menu: side panel on desktop, toggle sheet on mobile */}
      <button type="button" aria-label={t.layerMenu} aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}
        className={`glass absolute end-3 ${embedded ? "top-[60px]" : "top-[calc(env(safe-area-inset-top,0px)+72px)] lg:hidden"} z-10 grid h-12 w-12 place-items-center !rounded-full`}>
        <Layers size={20} />
      </button>
      <aside className={`${menuOpen ? "block" : "hidden"} glass absolute end-3 ${embedded ? "top-[120px] max-h-[calc(100%-220px)]" : "top-[calc(env(safe-area-inset-top,0px)+132px)] max-h-[calc(100dvh-280px)] lg:top-[calc(env(safe-area-inset-top,0px)+72px)] lg:block"} z-10 w-[calc(100%-1.5rem)] max-w-xs overflow-y-auto p-3`} aria-label={t.layerMenu}>
        <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-white/55">{t.layerMenu}</p>
        {layerButtons}
        {layer === "satellite" && (
          <div className="seg mt-3 w-full" role="group" aria-label={t.layers.satellite}>
            {([["true", t.satTrue], ["ir", t.satIR], ["wv", t.satWV]] as [SatKind, string][]).map(([k, label]) => (
              <button key={k} type="button" data-on={satKind === k} aria-pressed={satKind === k} onClick={() => setSatKind(k)} className="flex-1">{label}</button>
            ))}
          </div>
        )}
        <p className="mb-2 mt-4 px-1 text-xs font-semibold uppercase tracking-wide text-white/55">{t.model}</p>
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={t.model}>
          {MODELS.map((m) => (
            <button key={m.id} type="button" data-on={model === m.id} aria-pressed={model === m.id}
              onClick={() => setModel(m.id)} className="chip px-3 py-2 text-start text-[13px]">
              {m.label}<span className="block text-[10px] text-white/50" dir="ltr">{m.res}</span>
            </button>
          ))}
        </div>
        <p className="mt-3 px-1 text-[10px] leading-relaxed text-white/45">{t.modelNote} {t.gridNote}</p>
      </aside>

      {/* Floating controls */}
      <div className="glass absolute start-3 top-1/2 z-10 flex -translate-y-1/2 flex-col gap-2 !rounded-[2rem] p-2">
        <button type="button" aria-label={t.zoomIn} onClick={() => map.current?.zoomIn()} className="chip grid h-11 w-11 place-items-center"><Plus size={19} /></button>
        <button type="button" aria-label={t.zoomOut} onClick={() => map.current?.zoomOut()} className="chip grid h-11 w-11 place-items-center"><Minus size={19} /></button>
        <button type="button" aria-label={t.locate} onClick={locate} className="chip grid h-11 w-11 place-items-center"><LocateFixed size={19} /></button>
        <button type="button" aria-label={t.toggleWind} aria-pressed={particlesOn} data-on={particlesOn} onClick={() => setParticlesOn((v) => !v)} className="chip grid h-11 w-11 place-items-center"><Wind size={19} /></button>
      </div>

      {/* Legend */}
      {def.scale.length > 0 && (
        <div className={`glass absolute ${embedded ? "bottom-[92px]" : "bottom-[calc(env(safe-area-inset-bottom,0px)+104px)]"} start-3 z-10 w-44 !rounded-2xl px-3 py-2 ${embedded ? "" : "lg:bottom-[calc(env(safe-area-inset-bottom,0px)+116px)]"}`} dir="ltr">
          <div className="h-2 rounded-full" style={{ background: legendGradient }} />
          <div className="mt-1 flex justify-between text-[10px] text-white/70">
            <span>{def.legendMin}</span><span>{def.unit}</span><span>{def.legendMax}</span>
          </div>
        </div>
      )}

      {/* Point forecast panel */}
      {pt && (
        <div className={`absolute inset-x-3 ${embedded ? "bottom-[92px]" : "bottom-[calc(env(safe-area-inset-bottom,0px)+104px)] lg:inset-x-auto lg:bottom-[calc(env(safe-area-inset-bottom,0px)+116px)] lg:end-3 lg:top-[calc(env(safe-area-inset-top,0px)+72px)] lg:w-96 lg:max-h-none"} z-10`}>
          <LocationPanel pt={pt} lang={lang} t={t} model={model} onClose={() => setPt(null)} />
        </div>
      )}

      {/* Timeline */}
      <div className={`glass absolute inset-x-3 ${embedded ? "bottom-3" : "bottom-[calc(env(safe-area-inset-bottom,0px)+12px)] lg:inset-x-6"} z-10 flex items-center gap-2 !rounded-full px-3 py-2`} dir="ltr">
        <button type="button" aria-label={playing ? t.tlPause : t.tlPlay} onClick={() => setPlaying((v) => !v)}
          className="chip grid h-11 w-11 shrink-0 place-items-center">
          {playing ? <Pause size={18} /> : <Play size={18} />}
        </button>
        <button type="button" aria-label="-1h" onClick={() => setHour((h) => Math.max(0, Math.floor(h) - 1))} className="chip grid h-9 w-9 shrink-0 place-items-center"><ChevronLeft size={16} /></button>
        <div className="min-w-0 flex-1">
          <input type="range" min={0} max={Math.max(1, times.length - 1)} step={0.05} value={hour}
            onChange={(e) => { setPlaying(false); setHour(parseFloat(e.target.value)); }}
            aria-label={t.validAt} className="w-full accent-[#2f8bff]" />
          <p className="truncate text-center text-[11px] text-white/75">
            <span dir={lang === "ar" ? "rtl" : "ltr"}>{t.validAt}: {validLabel}</span>
            {Math.abs(hour - nowH) < 0.6
              ? <span className="text-emerald-300"> · {t.now}</span>
              : hour < nowH
                ? <span className="text-sky-300"> · {t.past}</span>
                : <span className="text-amber-300"> · {t.forecast}</span>}
          </p>
        </div>
        <button type="button" onClick={() => { setPlaying(false); setHour(nowH); }} className="chip h-9 shrink-0 px-3 text-xs">{t.goNow}</button>
        <button type="button" aria-label="+1h" onClick={() => setHour((h) => Math.min(maxHour, Math.floor(h) + 1))} className="chip grid h-9 w-9 shrink-0 place-items-center"><ChevronRight size={16} /></button>
        <div className="seg shrink-0" role="group" aria-label={t.speed}>
          {[0.5, 1, 2, 4].map((s) => (
            <button key={s} type="button" data-on={speed === s} aria-pressed={speed === s} onClick={() => setSpeed(s)}>{s}×</button>
          ))}
        </div>
      </div>
    </div>
  );
}
