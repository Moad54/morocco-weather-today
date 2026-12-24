"use client";
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";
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
import { ESRI_ATTRIBUTION, ESRI_DARK_BASE, ESRI_DARK_REF, OPENTOPO_ATTRIBUTION, OPENTOPO_TILES, OSM_ATTRIBUTION, OSM_TILES, WIKIMEDIA_ATTRIBUTION, WIKIMEDIA_TILES } from "@/lib/basemaps";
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

/** Find the most recent date (up to 45 days back) for which GIBS actually has imagery.
 *  GIBS daily products can lag ~3 weeks (verified 2026-12-23: newest = 2026-12-02),
 *  so a short probe window finds nothing and the satellite layer paints black. */
async function probeSatDate(kind: SatKind): Promise<string | null> {
  for (let back = 0; back <= 45; back++) {
    const d = new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
    try {
      const r = await fetch(gibsUrl(kind, d).replace("{z}", "5").replace("{y}", "12").replace("{x}", "15"));
      if (!r.ok) continue;
      const blob = await r.blob();
      // Blank placeholder tiles are ~934 B; real imagery is larger. Never
      // label a date whose tile is a placeholder.
      if (blob.type.startsWith("image/") && blob.size > 1200) return d;
    } catch { /* keep probing older dates */ }
  }
  return null;
}

/** Hourly marine/air grid via the shared server cache (/api/aux, 2 h) —
 *  browsers never fetch 210 locations directly from Open-Meteo. */
async function fetchAuxGrid(source: "marine" | "air", varName: string, signal: AbortSignal): Promise<GridData> {
  const r = await fetch(`/api/aux?source=${source}`, { signal });
  if (!r.ok) throw new Error("aux");
  const j = (await r.json()) as GridData;
  if (!j || !Array.isArray(j.times) || !j.vars?.[varName]) throw new Error("aux shape");
  j.fetchedAt = Date.now();
  return j;
}

interface Hit { name: string; sub?: string; lat: number; lon: number }

/** True only if this device/browser can really create a WebGL context (some Android phones/WebViews cannot, or blocklist the GPU — MapLibre then paints a black canvas while DOM controls still show). */
function webglWorks(): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") || c.getContext("webgl") || c.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return false;
    const ext = gl.getExtension("WEBGL_lose_context");
    ext?.loseContext();
    return true;
  } catch { return false; }
}

export default function WindyMap({ lang, t, onLang, embedded = false }: { lang: Lang; t: Dict; onLang: (l: Lang) => void; embedded?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const fieldCv = useRef<HTMLCanvasElement>(null);
  const partCv = useRef<HTMLCanvasElement>(null);
  const nightCv = useRef<HTMLCanvasElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const lmap = useRef<Leaflet.Map | null>(null);
  const leaflet = useRef<typeof Leaflet | null>(null);
  const rasterBase = useRef<Leaflet.TileLayer | null>(null);
  const rasterOver = useRef<Leaflet.TileLayer | null>(null);
  const engineRef = useRef<"gl" | "raster">("gl");
  const marker = useRef<{ remove: () => void } | null>(null);
  const cityMarkers = useRef<{ remove: () => void }[]>([]);
  const grids = useRef(new Map<string, GridData>());
  const gridInflight = useRef(new Map<string, Promise<void>>());
  const stateRef = useRef({ layer: "temp" as LayerId, hour: 0, model: "best_match" as ModelId, particles: true });
  const timesRef = useRef<string[]>([]);

  // Opens on the temperature color field + wind particles (Windy look) everywhere;
  // satellite is one tap away. (Satellite-first read as a black box at night:
  // IR imagery is near-black over cold land and hid the basemap entirely.)
  const [layer, setLayer] = useState<LayerId>("temp");
  const [engine, setEngine] = useState<"gl" | "raster">("gl");
  const [mapReady, setMapReady] = useState(false);
  const [viewTick, setViewTick] = useState(0);
  const [model, setModel] = useState<ModelId>("best_match");
  const [hour, setHour] = useState(0);
  const [nowH, setNowH] = useState(0);
  const [times, setTimes] = useState<string[]>([]);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [particlesOn, setParticlesOn] = useState(true);
  const [pt, setPt] = useState<Pt | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // Day = true color, night = infrared (auto by Morocco local time; user can switch).
  const [satKind, setSatKind] = useState<SatKind>(() => {
    try {
      const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Africa/Casablanca" }).format(new Date()));
      return h >= 6 && h < 19 ? "true" : "ir";
    } catch { return "true"; }
  });
  const [satDate, setSatDate] = useState<string | null>(null);
  const [radarTime, setRadarTime] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [centerVal, setCenterVal] = useState<number | null>(null);
  const [gridTick, setGridTick] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);
  // Fallback field from the 76 cities (/api/cities, always server-cached):
  // if a grid request fails, the map still paints real current values
  // (inverse-distance interpolation) instead of an empty dark box.
  const cityNow = useRef<{ lat: number; lon: number; v: Record<string, number> }[]>([]);
  const [cityTick, setCityTick] = useState(0);
  useEffect(() => {
    let dead = false;
    fetch("/api/cities").then((r) => { if (!r.ok) throw new Error("cities"); return r.json(); })
      .then((j: { forecasts?: { current?: Record<string, number> }[] }) => {
        if (dead || !j.forecasts?.length) return;
        cityNow.current = CITIES.map((c, i) => {
          const cur = j.forecasts![i]?.current ?? {};
          const v: Record<string, number> = {};
          for (const k of ["temperature_2m", "apparent_temperature", "precipitation", "cloud_cover", "pressure_msl", "relative_humidity_2m", "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m"])
            if (typeof cur[k] === "number") v[k] = cur[k];
          return { lat: c.lat, lon: c.lon, v };
        }).filter((x) => Object.keys(x.v).length);
        setCityTick((n) => n + 1);
      }).catch(() => { /* grid remains primary */ });
    return () => { dead = true; };
  }, [refreshTick]);
  const idw = useCallback((varName: string, lat: number, lon: number): number | null => {
    let sum = 0, w = 0;
    for (const c of cityNow.current) {
      const val = c.v[varName]; if (val == null) continue;
      const d2 = (c.lat - lat) ** 2 + (c.lon - lon) ** 2;
      const weight = 1 / (d2 + 0.04);
      sum += val * weight; w += weight;
    }
    return w ? sum / w : null;
  }, []);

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
    const key0 = d.source === "grid" && d.group ? `${m}:${d.group}` : d.source;
    // Dedupe concurrent requests; a forced refresh still respects 20 min freshness.
    const existing = grids.current.get(key0);
    if (existing && Date.now() - (existing.fetchedAt ?? 0) < 20 * 60 * 1000) return;
    const pending = gridInflight.current.get(key0);
    if (pending) return pending;
    const run = (async () => {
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
    })();
    gridInflight.current.set(key0, run);
    try { await run; } finally { gridInflight.current.delete(key0); }
  }, [t.dataUnavailable]);

  // Engine-agnostic projection helpers (MapLibre GL or Leaflet raster fallback).
  const project = useCallback((lon: number, lat: number) => {
    if (engineRef.current === "raster" && lmap.current) {
      const p = lmap.current.latLngToContainerPoint([lat, lon]); return { x: p.x, y: p.y };
    }
    return map.current ? map.current.project([lon, lat]) : { x: 0, y: 0 };
  }, []);
  const unproject = useCallback((x: number, y: number) => {
    if (engineRef.current === "raster" && lmap.current) {
      const ll = lmap.current.containerPointToLatLng([x, y]); return { lat: ll.lat, lng: ll.lng };
    }
    return map.current ? map.current.unproject([x, y]) : { lat: 0, lng: 0 };
  }, []);
  const zoomNow = useCallback(() => (engineRef.current === "raster" ? lmap.current?.getZoom() : map.current?.getZoom()) ?? 5.4, []);
  const centerNow = useCallback(() => {
    if (engineRef.current === "raster" && lmap.current) { const c = lmap.current.getCenter(); return { lat: c.lat, lng: c.lng }; }
    return map.current?.getCenter() ?? { lat: 31.8, lng: -7.5 };
  }, []);
  const rectNow = useCallback(() => el.current?.getBoundingClientRect() ?? { width: 0, height: 0 }, []);

  // Map init: MapLibre when WebGL truly works; otherwise (or if tiles never paint)
  // automatic Leaflet raster fallback — the user must never see a black canvas.
  useEffect(() => {
    if (!el.current || map.current || lmap.current) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setParticlesOn(false);
    if (!webglWorks()) { engineRef.current = "raster"; setEngine("raster"); return; }
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: el.current,
        center: [-7.5, 31.8], zoom: 5.4, minZoom: 3, maxZoom: 12,
        attributionControl: { compact: true },
        style: {
          version: 8,
          sources: {
            // Bright OSM basemap first: borders, roads and city labels are
            // clearly visible even before any weather layer paints — the map
            // must never read as an empty black box (Oscar's repeated report).
            base: { type: "raster", tiles: [OSM_TILES], tileSize: 256, maxzoom: 19, attribution: OSM_ATTRIBUTION },
            "base-ref": { type: "raster", tiles: [ESRI_DARK_REF], tileSize: 256, maxzoom: 16 },
          },
          layers: [{ id: "base", type: "raster", source: "base" }],
        },
      });
    } catch {
      engineRef.current = "raster"; setEngine("raster");
      return;
    }
    map.current = m;
    let painted = false;
    const toRaster = () => {
      if (engineRef.current === "raster") return;
      engineRef.current = "raster";
      try { m.remove(); } catch { /* already gone */ }
      map.current = null;
      if (el.current) el.current.innerHTML = "";
      setMapReady(false);
      setEngine("raster");
    };
    // Basemap fallback chain inside GL: Esri → OSM → Wikimedia → OpenTopoMap.
    const chain: [string, string][] = [[WIKIMEDIA_TILES, WIKIMEDIA_ATTRIBUTION], [OPENTOPO_TILES, OPENTOPO_ATTRIBUTION], [ESRI_DARK_BASE, ESRI_ATTRIBUTION]];
    let chainIdx = 0, tileErrors = 0;
    m.on("error", (e) => {
      const msg = String((e as { error?: { message?: string } }).error?.message ?? "");
      if (!/tile|ajax|fetch|network/i.test(msg)) return;
      if (++tileErrors < 3) return;
      tileErrors = 0;
      const next = chain[chainIdx++];
      if (!next) { if (!painted) toRaster(); return; }
      try {
        for (const id of ["base-ref", "base"]) { if (m.getLayer(id)) m.removeLayer(id); if (m.getSource(id)) m.removeSource(id); }
        m.addSource("base", { type: "raster", tiles: [next[0]], tileSize: 256, attribution: next[1] });
        m.addLayer({ id: "base", type: "raster", source: "base" }, m.getStyle().layers[0]?.id);
        setErr(t.basemapFb);
      } catch { toRaster(); }
    });
    m.on("sourcedata", (e) => { if (e.sourceId === "base" && e.tile) { painted = true; setMapReady(true); } });
    m.on("load", () => {
      m.resize();
      m.fitBounds([[-17.2, 27.4], [-0.8, 36.2]], { padding: 12, duration: 0 });
      setViewTick((n) => n + 1);
    });
    m.on("moveend", () => setViewTick((n) => n + 1));
    m.on("resize", () => setViewTick((n) => n + 1));
    m.on("click", (e) => setPt({ lat: e.lngLat.lat, lon: e.lngLat.lng }));
    m.getCanvas().addEventListener("webglcontextlost", (e) => { e.preventDefault(); toRaster(); });
    // Watchdog: controls rendered but no tile painted within 8s = black map → raster.
    const watchdog = setTimeout(() => { if (!painted) toRaster(); }, 5000);
    const ro = new ResizeObserver(() => { try { m.resize(); } catch { /* noop */ } });
    if (el.current) ro.observe(el.current);
    return () => { clearTimeout(watchdog); ro.disconnect(); try { m.remove(); } catch { /* noop */ } if (map.current === m) map.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Leaflet raster fallback engine (no WebGL needed; same overlays/markers/timeline).
  useEffect(() => {
    if (engine !== "raster" || !el.current || lmap.current) return;
    let dead = false;
    let m: Leaflet.Map | null = null;
    import("leaflet").then((mod) => {
      if (dead || !el.current) return;
      const L = mod.default ?? (mod as unknown as typeof Leaflet);
      leaflet.current = L;
      el.current.innerHTML = "";
      m = L.map(el.current, { center: [31.8, -7.5], zoom: 5, minZoom: 3, maxZoom: 12, zoomControl: false, attributionControl: true });
      lmap.current = m;
      const chain: [string, string][] = [
        [OSM_TILES, OSM_ATTRIBUTION], [WIKIMEDIA_TILES, WIKIMEDIA_ATTRIBUTION],
        [OPENTOPO_TILES, OPENTOPO_ATTRIBUTION], [ESRI_DARK_BASE, ESRI_ATTRIBUTION],
      ];
      // Labels/boundaries live in their own pane ABOVE weather overlays, so
      // satellite/radar never bury place names.
      if (!m.getPane("labels")) {
        const pane = m.createPane("labels");
        pane.style.zIndex = "650";
        pane.style.pointerEvents = "none";
      }
      L.tileLayer(ESRI_DARK_REF, { maxZoom: 16, pane: "labels" }).addTo(m);
      let idx = 0, errors = 0;
      const addBase = () => {
        const [url, attribution] = chain[idx];
        const tl = L.tileLayer(url, { maxZoom: 16, attribution });
        let loaded = false;
        tl.on("tileload", () => { loaded = true; setMapReady(true); });
        const fail = () => {
          if (idx < chain.length - 1) { idx++; errors = 0; tl.remove(); addBase(); setErr(t.basemapFb); }
          else setErr(t.mapFail);
        };
        tl.on("tileerror", () => { if (++errors >= 3) fail(); });
        // Watchdog: no tile painted within 6 s → next basemap in the chain.
        setTimeout(() => { if (!loaded && rasterBase.current === tl) fail(); }, 6000);
        tl.addTo(m!);
        rasterBase.current = tl;
      };
      addBase();
      m.fitBounds([[27.4, -17.2], [36.2, -0.8]], { padding: [12, 12] });
      m.on("click", (e: Leaflet.LeafletMouseEvent) => setPt({ lat: e.latlng.lat, lon: e.latlng.lng }));
      m.on("moveend zoomend resize", () => setViewTick((n) => n + 1));
      setTimeout(() => { m?.invalidateSize(); setViewTick((n) => n + 1); }, 60);
    }).catch(() => setErr(t.mapFail));
    return () => { dead = true; m?.remove(); if (lmap.current === m) lmap.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine]);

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

  // Satellite / radar raster layers (MapLibre source or Leaflet tile layer)
  useEffect(() => {
    if (engine === "raster") {
      const m = lmap.current, L = leaflet.current;
      if (!m || !L) return;
      rasterOver.current?.remove(); rasterOver.current = null;
      if (layer === "satellite" && satDate) {
        rasterOver.current = L.tileLayer(gibsUrl(satKind, satDate), { opacity: 0.9, className: "sat-bright", maxNativeZoom: SAT[satKind].max, maxZoom: 12, attribution: "Imagery courtesy NASA GIBS / EOSDIS" }).addTo(m);
      }
      if (layer === "radar" && radarPath.current) {
        rasterOver.current = L.tileLayer(`https://tilecache.rainviewer.com${radarPath.current}/256/{z}/{x}/{y}/2/1_1.png`, { opacity: 0.78, maxNativeZoom: 7, maxZoom: 12, attribution: "Weather data by RainViewer" }).addTo(m);
      }
      return;
    }
    const m = map.current;
    if (!m) return;
    const apply = () => {
      for (const id of ["sat", "radar"]) {
        if (m.getLayer(id)) m.removeLayer(id);
        if (m.getSource(id)) m.removeSource(id);
      }
      if (layer === "satellite" && satDate) {
        m.addSource("sat", { type: "raster", tiles: [gibsUrl(satKind, satDate)], tileSize: 256, maxzoom: SAT[satKind].max, attribution: "Imagery courtesy NASA GIBS / EOSDIS" });
        m.addLayer({ id: "sat", type: "raster", source: "sat", paint: { "raster-opacity": 0.9, "raster-brightness-min": 0.18, "raster-contrast": 0.1 } });
      }
      if (layer === "radar" && radarPath.current) {
        m.addSource("radar", { type: "raster", tiles: [`https://tilecache.rainviewer.com${radarPath.current}/256/{z}/{x}/{y}/2/1_1.png`], tileSize: 256, maxzoom: 7, attribution: "Weather data by RainViewer" });
        m.addLayer({ id: "radar", type: "raster", source: "radar", paint: { "raster-opacity": 0.78 } });
      }
      // Place labels/boundaries above satellite/radar so cities stay readable.
      if ((layer === "satellite" && satDate) || (layer === "radar" && radarPath.current)) {
        if (m.getLayer("base-ref")) m.removeLayer("base-ref");
        if (m.getSource("base-ref")) m.addLayer({ id: "base-ref", type: "raster", source: "base-ref" });
      }
    };
    if (m.loaded()) apply(); else m.once("load", apply);
  }, [layer, satKind, satDate, radarTime, engine, mapReady]);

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
    const cv = fieldCv.current;
    if (!cv || (!map.current && !lmap.current)) return;
    const { layer: l, hour: h, model: md } = stateRef.current;
    const d = layerDef(l);
    const rect = rectNow();
    if (cv.width !== Math.round(rect.width) || cv.height !== Math.round(rect.height)) {
      cv.width = Math.round(rect.width); cv.height = Math.round(rect.height);
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    const g = gridFor(l, md);
    if ((!g || !d.var) && d.var && d.scale.length && cityNow.current.length) {
      // Grid unavailable → paint current city-interpolated field (real data).
      const OW = 200, OH = 150;
      const off = document.createElement("canvas"); off.width = OW; off.height = OH;
      const octx = off.getContext("2d")!;
      const img = octx.createImageData(OW, OH);
      for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) {
        const ll = unproject((i / (OW - 1)) * cv.width, (j / (OH - 1)) * cv.height);
        if (ll.lat < 20 || ll.lat > 36.5 || ll.lng < -18 || ll.lng > 0) continue;
        const v = idw(d.var, ll.lat, ll.lng);
        if (v == null) continue;
        const [r, gg, b, a] = colorAt(d.scale, v);
        const k = (j * OW + i) * 4;
        img.data[k] = r; img.data[k + 1] = gg; img.data[k + 2] = b; img.data[k + 3] = a;
      }
      octx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true; ctx.globalAlpha = 0.88;
      ctx.drawImage(off, 0, 0, cv.width, cv.height); ctx.globalAlpha = 1;
      const c = centerNow(); setCenterVal(idw(d.var, c.lat, c.lng));
      return;
    }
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
    const nw = project(g.lon0, g.lat1), se = project(g.lon1, g.lat0);
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = l === "clouds" || l === "fog" ? 0.95 : 0.88;
    ctx.drawImage(off, nw.x, nw.y, se.x - nw.x, se.y - nw.y);
    ctx.globalAlpha = 1;
    const c = centerNow();
    setCenterVal(sampleVar(g, d.var, h, c.lat, c.lng));
  }, [gridFor, project, centerNow, rectNow, unproject, idw]);

  useEffect(() => {
    const raf = requestAnimationFrame(drawField);
    return () => cancelAnimationFrame(raf);
  }, [drawField, layer, hour, model, loading, viewTick, engine, mapReady, gridTick, cityTick]);

  // Day/night terminator shading from real solar position at the timeline's valid time
  const drawNight = useCallback(() => {
    const cv = nightCv.current;
    if (!cv || (!map.current && !lmap.current)) return;
    const rect = rectNow();
    if (cv.width !== Math.round(rect.width) || cv.height !== Math.round(rect.height)) {
      cv.width = Math.round(rect.width); cv.height = Math.round(rect.height);
    }
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const iso = timesRef.current[Math.max(0, Math.min(timesRef.current.length - 1, Math.round(stateRef.current.hour)))];
    const when = iso ? new Date(`${iso}:00+01:00`) : new Date(); // grid times are Africa/Casablanca (UTC+1)
    const sub = subsolarPoint(when);
    const maxA = stateRef.current.layer === "satellite" ? 0.1 : 0.12;
    const OW = 200, OH = 150;
    const off = document.createElement("canvas"); off.width = OW; off.height = OH;
    const octx = off.getContext("2d")!;
    const img = octx.createImageData(OW, OH);
    for (let j = 0; j < OH; j++) for (let i = 0; i < OW; i++) {
      const ll = unproject((i / (OW - 1)) * cv.width, (j / (OH - 1)) * cv.height);
      const a = nightAlpha(ll.lat, ll.lng, sub) * maxA;
      if (a <= 0.003) continue;
      const k = (j * OW + i) * 4;
      img.data[k] = 2; img.data[k + 1] = 6; img.data[k + 2] = 26; img.data[k + 3] = Math.round(a * 255);
    }
    octx.putImageData(img, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, 0, 0, cv.width, cv.height);
  }, [unproject, rectNow]);

  useEffect(() => {
    const raf = requestAnimationFrame(drawNight);
    return () => cancelAnimationFrame(raf);
  }, [drawNight, layer, hour, times, loading, viewTick, engine, mapReady]);

  // Wind particles
  useEffect(() => {
    const cv = partCv.current;
    if (!cv || !particlesOn || (!map.current && !lmap.current)) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const count = window.innerWidth < 640 ? 800 : 1500;
    const ps = Array.from({ length: count }, () => ({ x: 0, y: 0, age: 0, max: 0 }));
    let w = 0, h = 0, raf = 0;
    const respawn = (p: (typeof ps)[number]) => { p.x = Math.random() * w; p.y = Math.random() * h; p.age = 0; p.max = 50 + Math.random() * 90; };
    const size = () => { const r = rectNow(); w = cv.width = Math.round(r.width); h = cv.height = Math.round(r.height); ps.forEach(respawn); };
    size();
    const frame = () => {
      const g = grids.current.get(`${stateRef.current.model}:main`);
      ctx.globalCompositeOperation = "destination-out";
      ctx.fillStyle = "rgba(0,0,0,.08)"; ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = "source-over";
      ctx.lineWidth = 1.3; ctx.lineCap = "round";
      if (g || cityNow.current.length) {
        const k = 0.045 * Math.pow(2, (zoomNow() - 5) * 0.55);
        for (const p of ps) {
          const ll = unproject(p.x, p.y);
          let v = g ? sampleWindUV(g, stateRef.current.hour, ll.lat, ll.lng) : null;
          if (!v && cityNow.current.length) {
            const sp = idw("wind_speed_10m", ll.lat, ll.lng), dir = idw("wind_direction_10m", ll.lat, ll.lng);
            if (sp != null && dir != null) { const r = (dir * Math.PI) / 180; v = [-sp * Math.sin(r), -sp * Math.cos(r)]; }
          }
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
    window.addEventListener("resize", size);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", size); ctx.clearRect(0, 0, w, h); };
  }, [particlesOn, loading, engine, mapReady, unproject, zoomNow, rectNow, idw, cityTick]);

  // City markers with live (timeline) temperature (both engines)
  useEffect(() => {
    if (!map.current && !lmap.current) return;
    cityMarkers.current.forEach((mk) => mk.remove());
    cityMarkers.current = [];
    const g = grids.current.get(`${model}:main`);
    const zoom = zoomNow();
    const rect = rectNow();
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    CITIES.forEach((c, i) => {
      if (zoom < 5.6 && i >= 21) return;
      const pt2 = project(c.lon, c.lat);
      const w = zoom >= 5.6 ? 118 : 52, h = 26;
      if (pt2.x < 34 || pt2.y < 20 || pt2.x > rect.width - 34 || pt2.y > rect.height - 20) return;
      if (placed.some((b) => Math.abs(b.x - pt2.x) < (b.w + w) / 2 && Math.abs(b.y - pt2.y) < (b.h + h) / 2)) return;
      placed.push({ x: pt2.x, y: pt2.y, w, h });
      const temp = (g ? sampleVar(g, "temperature_2m", hour, c.lat, c.lon) : null) ?? cityNow.current[i]?.v.temperature_2m ?? null;
      const div = document.createElement("div");
      div.className = "pin";
      div.innerHTML = `<b dir="ltr">${temp == null ? "–" : `${Math.round(temp)}°`}</b>${zoom >= 5.6 ? `<span class="pin-name">${cityName(c, lang)}</span>` : ""}`;
      div.style.cursor = "pointer";
      div.addEventListener("click", (e) => { e.stopPropagation(); setPt({ lat: c.lat, lon: c.lon, label: cityName(c, lang) }); });
      if (engineRef.current === "raster" && lmap.current && leaflet.current) {
        const L = leaflet.current;
        const mk = L.marker([c.lat, c.lon], { icon: L.divIcon({ className: "", html: div, iconSize: [w, h], iconAnchor: [w / 2, h / 2] }) }).addTo(lmap.current);
        cityMarkers.current.push(mk);
      } else if (map.current) {
        cityMarkers.current.push(new maplibregl.Marker({ element: div }).setLngLat([c.lon, c.lat]).addTo(map.current));
      }
    });
  }, [hour, model, lang, loading, viewTick, engine, mapReady, project, zoomNow, rectNow, gridTick, cityTick]);

  // Selected point marker
  useEffect(() => {
    marker.current?.remove(); marker.current = null;
    if (!pt) return;
    const div = document.createElement("div");
    div.style.cssText = "width:16px;height:16px;border-radius:50%;background:#2f8bff;border:2px solid #8ec5ff;box-shadow:0 0 14px #2f8bff";
    if (engineRef.current === "raster" && lmap.current && leaflet.current) {
      const L = leaflet.current;
      marker.current = L.marker([pt.lat, pt.lon], { icon: L.divIcon({ className: "", html: div, iconSize: [16, 16], iconAnchor: [8, 8] }) }).addTo(lmap.current);
    } else if (map.current) {
      marker.current = new maplibregl.Marker({ element: div }).setLngLat([pt.lon, pt.lat]).addTo(map.current);
    }
  }, [pt, engine, mapReady]);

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
    if (engineRef.current === "raster") lmap.current?.flyTo([lat, lon], Math.max(zoomNow(), 8), { duration: 1.2 });
    else map.current?.flyTo({ center: [lon, lat], zoom: Math.max(zoomNow(), 8), duration: 1200 });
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

  const ORDER: LayerId[] = ["rain", "storm", "clouds", "temp", "wind", "snow", "pressure", "satellite",
    "radar", "feels", "gusts", "humidity", "fog", "snowdepth", "waves", "dust", "freezing"];
  const layerButtons = (
    <div className="grid grid-cols-2 gap-1.5">
      {ORDER.map((id) => LAYERS.find((x) => x.id === id)!).map((l) => (
        <button key={l.id} type="button" data-on={layer === l.id} aria-pressed={layer === l.id}
          onClick={() => { setLayer(l.id); setMenuOpen(false); }}
          className="chip flex items-center gap-2 px-3 py-2 text-start text-[13px]">
          <span className="shrink-0">{ICONS[l.id]}</span><span className="truncate">{t.layers[l.id]}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className={embedded ? "relative h-[600px] overflow-hidden rounded-[1.75rem] bg-[#dbe7f3] sm:h-[640px]" : "absolute inset-0 overflow-hidden bg-[#dbe7f3]"}>
      <div ref={el} className="absolute inset-0" dir="ltr" />
      <canvas ref={fieldCv} className="pointer-events-none absolute inset-0 z-[5] h-full w-full" aria-hidden />
      <canvas ref={nightCv} className="pointer-events-none absolute inset-0 z-[6] h-full w-full" aria-hidden title={t.nightShade} />
      <canvas ref={partCv} className="pointer-events-none absolute inset-0 z-[7] h-full w-full" aria-hidden />

      {!mapReady && (
        <div className="absolute inset-0 z-[8] grid place-items-center bg-[#dbe7f3]" role="status">
          <div className="text-center">
            <div className="skeleton mx-auto mb-3 h-10 w-10 !rounded-full" />
            <p className="text-sm text-white/70">{t.loading}</p>
            {err && <button type="button" className="chip mt-3 px-4 py-2 text-sm" onClick={() => window.location.reload()}>{t.retry}</button>}
          </div>
        </div>
      )}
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
      <div className={`glass absolute start-3 ${embedded ? "top-[60px]" : "top-[calc(env(safe-area-inset-top,0px)+72px)]"} z-10 max-w-[calc(100%-5.5rem)] truncate !rounded-full px-4 py-1.5 text-[11px] text-white/80`} role="status">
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
      <div className={`glass absolute start-3 ${embedded ? "top-[104px]" : "top-[calc(env(safe-area-inset-top,0px)+116px)]"} z-10 flex flex-col gap-1.5 !rounded-[2rem] p-1.5`}>
        <button type="button" aria-label={t.zoomIn} onClick={() => (engineRef.current === "raster" ? lmap.current?.zoomIn() : map.current?.zoomIn())} className="chip grid h-10 w-10 place-items-center"><Plus size={19} /></button>
        <button type="button" aria-label={t.zoomOut} onClick={() => (engineRef.current === "raster" ? lmap.current?.zoomOut() : map.current?.zoomOut())} className="chip grid h-10 w-10 place-items-center"><Minus size={19} /></button>
        <button type="button" aria-label={t.locate} onClick={locate} className="chip grid h-10 w-10 place-items-center"><LocateFixed size={19} /></button>
        <button type="button" aria-label={t.toggleWind} aria-pressed={particlesOn} data-on={particlesOn} onClick={() => setParticlesOn((v) => !v)} className="chip grid h-10 w-10 place-items-center"><Wind size={19} /></button>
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
        <div className="seg hidden shrink-0 sm:flex" role="group" aria-label={t.speed}>
          {[0.5, 1, 2, 4].map((s) => (
            <button key={s} type="button" data-on={speed === s} aria-pressed={speed === s} onClick={() => setSpeed(s)}>{s}×</button>
          ))}
        </div>
      </div>
    </div>
  );
}
