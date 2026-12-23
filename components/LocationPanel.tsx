"use client";
import { useEffect, useMemo, useState } from "react";
import { Droplets, Gauge, Navigation, RefreshCw, Thermometer, Cloud, CloudRain, Wind, X } from "lucide-react";
import { CITIES, cityName } from "@/lib/cities";
import { Dict, Lang } from "@/lib/i18n";
import { num, weekday } from "@/lib/format";
import { compass, kind } from "@/lib/weather";
import { WeatherIcon } from "./WeatherIcon";

export interface Pt { lat: number; lon: number; label?: string }
interface PointData {
  current: { time: string; temperature_2m: number; apparent_temperature: number; relative_humidity_2m: number; pressure_msl: number;
    wind_speed_10m: number; wind_direction_10m: number; wind_gusts_10m: number; precipitation: number; cloud_cover: number; weather_code: number; is_day: number };
  hourly: { time: string[]; temperature_2m: (number | null)[]; precipitation: (number | null)[]; weather_code: (number | null)[] };
  daily: { time: string[]; weather_code: (number | null)[]; temperature_2m_max: (number | null)[]; temperature_2m_min: (number | null)[];
    precipitation_sum: (number | null)[]; snowfall_sum: (number | null)[] };
}

const km = (a: Pt, b: { lat: number; lon: number }) => {
  const r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lon - a.lon) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

/** 48 h temperature line + precipitation bars (real Open-Meteo hourly values). */
function HourlyChart({ d, lang, t }: { d: PointData; lang: Lang; t: Dict }) {
  const start = Math.max(0, d.hourly.time.findIndex((x) => x >= d.current.time.slice(0, 13) + ":00"));
  const temps = d.hourly.temperature_2m.slice(start, start + 48);
  const prec = d.hourly.precipitation.slice(start, start + 48);
  const times = d.hourly.time.slice(start, start + 48);
  const vals = temps.filter((v): v is number => v != null);
  if (!vals.length) return null;
  const lo = Math.min(...vals) - 1, hi = Math.max(...vals) + 1;
  const W = 320, H = 92, pad = 6;
  const x = (i: number) => pad + (i / Math.max(1, temps.length - 1)) * (W - 2 * pad);
  const y = (v: number) => H - 18 - ((v - lo) / (hi - lo)) * (H - 34);
  const line = temps.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean).join(" ");
  const pMax = Math.max(2, ...prec.map((v) => v ?? 0));
  return (
    <figure className="chip !rounded-2xl p-3">
      <figcaption className="mb-1 flex justify-between text-xs text-white/60">
        <span>{t.hourlyChart} · 48h</span>
        <span dir="ltr">{num(lang, lo + 1)}° – {num(lang, hi - 1)}°</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`${t.hourlyChart} 48h`}>
        {prec.map((v, i) => v != null && v > 0 ? (
          <rect key={i} x={x(i) - 2} y={H - 14 - (v / pMax) * 26} width={4} height={(v / pMax) * 26} rx={1.5} fill="rgba(90,170,255,.75)" />
        ) : null)}
        <polyline points={line} fill="none" stroke="#f5a623" strokeWidth={2} strokeLinejoin="round" />
        {temps.map((v, i) => (v != null && i % 12 === 0 ? <circle key={i} cx={x(i)} cy={y(v)} r={2.6} fill="#f5a623" /> : null))}
        {times.map((tm, i) => (i % 12 === 0 ? (
          <text key={i} x={x(i)} y={H - 2} fontSize={8.5} fill="rgba(255,255,255,.55)" textAnchor="middle">{tm.slice(11, 16)}</text>
        ) : null))}
      </svg>
    </figure>
  );
}

export function LocationPanel({ pt, lang, t, model, onClose }: { pt: Pt; lang: Lang; t: Dict; model?: string; onClose: () => void }) {
  const [d, setD] = useState<PointData | null>(null);
  const [st, setSt] = useState<"load" | "err" | "ok">("load");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const ac = new AbortController();
    setSt("load");
    const p = new URLSearchParams({
      latitude: String(pt.lat), longitude: String(pt.lon), timezone: "auto", wind_speed_unit: "kmh", forecast_days: "10",
      current: "temperature_2m,apparent_temperature,relative_humidity_2m,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,cloud_cover,weather_code,is_day",
      hourly: "temperature_2m,precipitation,weather_code",
      daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum",
    });
    if (model && model !== "best_match") p.set("models", model);
    fetch(`https://api.open-meteo.com/v1/forecast?${p}`, { signal: ac.signal })
      .then((r) => { if (!r.ok) throw new Error("http"); return r.json(); })
      .then((j: PointData) => {
        if (!j.current || typeof j.current.temperature_2m !== "number" || !j.hourly?.time || !j.daily?.time) throw new Error("shape");
        setD(j); setSt("ok");
      })
      .catch((e: unknown) => { if ((e as Error)?.name !== "AbortError") setSt("err"); });
    return () => ac.abort();
  }, [pt.lat, pt.lon, model, retry]);

  const near = useMemo(() => CITIES.map((c) => ({ c, d: km(pt, c) })).sort((a, b) => a.d - b.d)[0], [pt]);
  const title = pt.label ?? `${t.nearest} ${cityName(near.c, lang)} · ${Math.round(near.d)} km`;
  const c = d?.current;
  const k = c ? kind(c.weather_code) : "clear";
  const Tile = ({ icon, label, v }: { icon: React.ReactNode; label: string; v: string }) => (
    <div className="chip !rounded-2xl p-3"><p className="flex items-center gap-1.5 text-xs text-white/60">{icon}{label}</p><p className="mt-1 text-lg font-medium" dir="ltr">{v}</p></div>
  );
  const mins = d ? d.daily.temperature_2m_min.filter((v): v is number => v != null) : [];
  const maxs = d ? d.daily.temperature_2m_max.filter((v): v is number => v != null) : [];
  const dayLo = mins.length ? Math.min(...mins) : 0;
  const dayHi = maxs.length ? Math.max(...maxs) : 1;

  return (
    <div className="glass rise max-h-[62dvh] overflow-y-auto p-5 lg:max-h-full">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="truncate text-base font-semibold">{title}</h2><p className="text-xs text-white/50" dir="ltr">{pt.lat.toFixed(2)}, {pt.lon.toFixed(2)}</p></div>
        <button type="button" onClick={onClose} aria-label={t.close} className="chip grid h-9 w-9 shrink-0 place-items-center"><X size={16} /></button>
      </div>
      {st === "load" && <div className="skeleton h-40" role="status" aria-label={t.loading} />}
      {st === "err" && (
        <div className="py-6 text-center text-sm text-white/70"><p>{t.errBody}</p>
          <button type="button" onClick={() => setRetry((n) => n + 1)} className="chip mt-3 inline-flex items-center gap-2 px-4 py-2"><RefreshCw size={14} />{t.retry}</button></div>
      )}
      {st === "ok" && d && c && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div><p className="text-6xl font-extralight leading-none" dir="ltr">{Math.round(c.temperature_2m)}°</p><p className="mt-2">{t.wc[k]}</p></div>
            <WeatherIcon kind={k} night={!c.is_day} size={52} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Tile icon={<Thermometer size={13} />} label={t.feels} v={`${Math.round(c.apparent_temperature)}°`} />
            <Tile icon={<Wind size={13} />} label={t.wind} v={`${Math.round(c.wind_speed_10m)} ${t.kmh}`} />
            <Tile icon={<Navigation size={13} style={{ transform: `rotate(${c.wind_direction_10m + 180}deg)` }} />} label={t.dir[compass(c.wind_direction_10m)]} v={`${Math.round(c.wind_direction_10m)}°`} />
            <Tile icon={<Wind size={13} />} label={t.gusts} v={`${Math.round(c.wind_gusts_10m)} ${t.kmh}`} />
            <Tile icon={<Droplets size={13} />} label={t.humidity} v={`${c.relative_humidity_2m}%`} />
            <Tile icon={<Gauge size={13} />} label={t.pressure} v={`${Math.round(c.pressure_msl)} hPa`} />
            <Tile icon={<CloudRain size={13} />} label={t.rainNow} v={`${c.precipitation.toFixed(1)} ${t.mm}`} />
            <Tile icon={<Cloud size={13} />} label={t.cloud} v={`${c.cloud_cover}%`} />
          </div>
          <HourlyChart d={d} lang={lang} t={t} />
          <div className="chip !rounded-2xl p-3">
            <p className="mb-2 text-xs text-white/60">{t.days10}</p>
            <ul className="divide-y divide-white/5">
              {d.daily.time.map((day, i) => {
                const mn = d.daily.temperature_2m_min[i], mx = d.daily.temperature_2m_max[i];
                const left = mn != null ? ((mn - dayLo) / Math.max(1, dayHi - dayLo)) * 100 : 0;
                const width = mn != null && mx != null ? Math.max(4, ((mx - mn) / Math.max(1, dayHi - dayLo)) * 100) : 0;
                return (
                  <li key={day} className="flex items-center gap-2 py-1.5 text-sm">
                    <span className="w-14 shrink-0 capitalize">{i === 0 ? t.today : weekday(lang, day)}</span>
                    <WeatherIcon kind={kind(d.daily.weather_code[i] ?? 3)} size={18} />
                    <span className="w-16 shrink-0 text-xs text-sky-300" dir="ltr">
                      {(d.daily.precipitation_sum[i] ?? 0) > 0 ? `${num(lang, d.daily.precipitation_sum[i], 1)} ${t.mm}` : ""}
                      {(d.daily.snowfall_sum[i] ?? 0) > 0 ? ` ❄${num(lang, d.daily.snowfall_sum[i], 1)}` : ""}
                    </span>
                    <span dir="ltr" className="text-white/60">{num(lang, mn)}°</span>
                    <span className="relative h-1.5 flex-1 rounded-full bg-white/10" dir="ltr">
                      <span className="absolute h-full rounded-full bg-gradient-to-r from-sky-400 to-amber-400" style={{ left: `${left}%`, width: `${width}%` }} />
                    </span>
                    <span dir="ltr" className="font-medium">{num(lang, mx)}°</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="text-[11px] text-white/45">{t.obsNote} · {t.source}: Open-Meteo · <span dir="ltr">{c.time.replace("T", " ")}</span></p>
        </div>
      )}
    </div>
  );
}
