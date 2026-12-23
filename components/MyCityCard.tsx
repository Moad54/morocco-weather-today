"use client";
import { Droplets, LocateFixed, MapPin, Navigation, Thermometer, Wind } from "lucide-react";
import { CITIES, cityName } from "@/lib/cities";
import { Dict, Lang } from "@/lib/i18n";
import { num } from "@/lib/format";
import type { Detected } from "@/lib/locate";
import { Forecast, compass, kind } from "@/lib/weather";
import { Glass } from "./Glass";
import { WeatherIcon } from "./WeatherIcon";

export type LocState = "asking" | "ip" | "done" | "fail";

/**
 * "Your city" hero card: auto-detected city with its temperature and how the
 * weather is right now, plus the next hours. Honest states while locating,
 * on failure, and when the visitor is outside Morocco.
 */
export function MyCityCard({ state, det, f, lang, t, manual, onRedetect }: {
  state: LocState; det: Detected | null; f: Forecast | null; lang: Lang; t: Dict; manual: boolean; onRedetect: () => void;
}) {
  if (state === "asking" || state === "ip") {
    return (
      <Glass className="flex items-center gap-4" >
        <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-volt/15 text-volt">
          <LocateFixed size={22} className="animate-pulse" />
        </span>
        <div className="min-w-0">
          <p className="font-medium" role="status">{t.locating}</p>
          <p className="mt-0.5 text-sm text-white/60">{state === "asking" ? t.locatingAsk : t.locatingIp}</p>
        </div>
      </Glass>
    );
  }
  if (state === "fail" || !det) {
    return (
      <Glass className="flex flex-wrap items-center gap-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-orange-400/15 text-orange-300"><MapPin size={22} /></span>
        <p className="min-w-0 flex-1 text-sm text-white/70" role="alert">{t.locateFail}</p>
        <button type="button" onClick={onRedetect} className="chip flex items-center gap-2 px-4 py-2 text-sm" data-on="true">
          <LocateFixed size={15} />{t.redetect}
        </button>
      </Glass>
    );
  }

  const city = CITIES.find((c) => c.id === det.cityId) ?? CITIES[0];
  const c = f?.current, k = c ? kind(c.weather_code) : null;
  const placeLabel = det.place && det.place.toLowerCase() !== city.en.toLowerCase() ? det.place : cityName(city, lang);
  const start = f ? Math.max(0, f.hourly.time.findIndex((x) => x >= (c?.time.slice(0, 13) ?? "") + ":00")) : 0;
  const hours = f ? f.hourly.time.slice(start, start + 8).map((tm, i) => ({
    tm, temp: f.hourly.temperature_2m[start + i], code: f.hourly.weather_code[start + i],
  })) : [];

  return (
    <Glass className="bg-gradient-to-br from-volt/25 via-transparent to-transparent">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-sm font-medium text-volt"><Navigation size={15} />{t.myCity}</p>
          <h2 className="mt-1 truncate text-3xl font-semibold">{placeLabel}</h2>
          <p className="mt-1 text-xs text-white/55">
            {det.source === "gps" ? t.viaGps : t.viaIp}
            {det.distKm > 2 && <> · {t.nearestCity}: {cityName(city, lang)} (<span dir="ltr">{num(lang, det.distKm)} km</span>)</>}
            {manual && <> · {t.manualCity}</>}
          </p>
          {!det.inMorocco && <p className="mt-1 text-xs text-orange-300">{t.outsideMa}</p>}
        </div>
        <button type="button" onClick={onRedetect} className="chip flex shrink-0 items-center gap-2 px-3 py-1.5 text-xs">
          <LocateFixed size={14} />{t.redetect}
        </button>
      </div>

      {c && k ? (
        <>
          <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3">
            <div className="flex items-center gap-3">
              <WeatherIcon kind={k} night={!c.is_day} size={52} />
              <p className="text-6xl font-extralight leading-none tracking-tighter" dir="ltr">{num(lang, c.temperature_2m)}°</p>
            </div>
            <div className="pb-1">
              <p className="text-lg">{t.wc[k]}</p>
              {f && <p className="text-sm text-white/60" dir="ltr">{t.high} {num(lang, f.daily.temperature_2m_max[0])}° · {t.low} {num(lang, f.daily.temperature_2m_min[0])}°</p>}
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1.5 pb-1 text-sm text-white/75">
              <span className="flex items-center gap-1.5"><Thermometer size={15} />{t.feels} <b dir="ltr">{num(lang, c.apparent_temperature)}°</b></span>
              <span className="flex items-center gap-1.5"><Wind size={15} /><b dir="ltr">{num(lang, c.wind_speed_10m)} {t.kmh}</b> {t.dir[compass(c.wind_direction_10m)]}</span>
              <span className="flex items-center gap-1.5"><Droplets size={15} />{num(lang, c.relative_humidity_2m)}%</span>
            </div>
          </div>
          {hours.length > 0 && (
            <div className="mt-4 flex gap-2 overflow-x-auto pb-1" aria-label={t.hourly}>
              {hours.map((h) => (
                <div key={h.tm} className="flex min-w-[58px] flex-col items-center gap-1 rounded-2xl bg-white/5 px-2 py-2 text-center">
                  <span className="text-[11px] text-white/55" dir="ltr">{h.tm.slice(11, 16)}</span>
                  <WeatherIcon kind={kind(h.code)} size={20} />
                  <span className="text-sm font-medium" dir="ltr">{num(lang, h.temp)}°</span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <p className="mt-4 text-sm text-white/60" role="status">{t.loading}</p>
      )}
      <p className="mt-3 text-[11px] text-white/40">{t.privacyLoc}</p>
    </Glass>
  );
}
