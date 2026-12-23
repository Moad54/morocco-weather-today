"use client";
import { useMemo, useState } from "react";
import { AlertTriangle, Droplets, LocateFixed, MapPin, Navigation, Search, Thermometer, Wind, X } from "lucide-react";
import { CITIES, cityName } from "@/lib/cities";
import { Dict, Lang } from "@/lib/i18n";
import { num } from "@/lib/format";
import type { Detected } from "@/lib/locate";
import { Forecast, compass, kind } from "@/lib/weather";
import { Glass } from "./Glass";
import { WeatherIcon } from "./WeatherIcon";

export type LocState = "asking" | "ip" | "done" | "fail";

/** Searchable 76-city picker: set your city in two taps, persisted by parent. */
function CityPicker({ lang, t, onPick, onClose }: {
  lang: Lang; t: Dict; onPick: (id: string) => void; onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return CITIES;
    return CITIES.filter((c) => [c.en, c.fr, c.ar].some((n) => n.toLowerCase().includes(s)));
  }, [q]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label={t.pickCity}>
      <div className="flex max-h-[82dvh] w-full max-w-md flex-col rounded-3xl bg-[#0e1a2e] p-4 shadow-2xl ring-1 ring-white/10">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-semibold">{t.pickCity}</h3>
          <button type="button" onClick={onClose} aria-label={t.close} className="chip flex h-9 w-9 items-center justify-center !rounded-full"><X size={17} /></button>
        </div>
        <label className="mt-3 flex items-center gap-2 rounded-2xl bg-white/5 px-3 py-2.5 ring-1 ring-white/10">
          <Search size={16} className="shrink-0 text-white/50" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.searchCity}
            className="w-full bg-transparent text-base outline-none placeholder:text-white/40" />
        </label>
        <div className="mt-3 overflow-y-auto">
          {list.length === 0 && <p className="py-6 text-center text-sm text-white/55">{t.noMatch}</p>}
          {list.map((c) => (
            <button key={c.id} type="button" onClick={() => { onPick(c.id); onClose(); }}
              className="flex w-full items-center justify-between gap-3 rounded-2xl px-3 py-2.5 text-start hover:bg-white/5">
              <span className="font-medium">{cityName(c, lang)}</span>
              <span className="text-xs text-white/40">{lang === "ar" ? c.fr : c.ar}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * "Your city" hero card. GPS detection is presented as the visitor's city;
 * an IP-approximate result is clearly labeled as possibly wrong, with a
 * prominent precise-GPS button and a "not my city" picker. A manual choice
 * is displayed as chosen-by-you, never as detected.
 */
export function MyCityCard({ state, det, f, lang, t, manual, manualCityId, onRedetect, onPickCity }: {
  state: LocState; det: Detected | null; f: Forecast | null; lang: Lang; t: Dict;
  manual: boolean; manualCityId: string | null; onRedetect: () => void; onPickCity: (id: string) => void;
}) {
  const [picker, setPicker] = useState(false);
  const pickerEl = picker ? <CityPicker lang={lang} t={t} onPick={onPickCity} onClose={() => setPicker(false)} /> : null;

  if (state === "asking" || state === "ip") {
    return (
      <Glass className="flex items-center gap-4">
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
  if ((state === "fail" || !det) && !manual) {
    return (
      <>
        <Glass className="flex flex-wrap items-center gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-orange-400/15 text-orange-300"><MapPin size={22} /></span>
          <p className="min-w-0 flex-1 text-sm text-white/70" role="alert">{t.locateFail}</p>
          <button type="button" onClick={() => setPicker(true)} className="chip flex items-center gap-2 px-4 py-2 text-sm" data-on="true">
            <Search size={15} />{t.pickCity}
          </button>
          <button type="button" onClick={onRedetect} className="chip flex items-center gap-2 px-4 py-2 text-sm">
            <LocateFixed size={15} />{t.preciseBtn}
          </button>
        </Glass>
        {pickerEl}
      </>
    );
  }

  const shownId = manual && manualCityId ? manualCityId : det?.cityId;
  const city = CITIES.find((c) => c.id === shownId) ?? CITIES[0];
  const approx = !manual && det?.source === "ip";
  const c = f?.current, k = c ? kind(c.weather_code) : null;
  const placeLabel = manual ? cityName(city, lang)
    : det?.place && det.place.toLowerCase() !== city.en.toLowerCase() ? det.place : cityName(city, lang);
  const start = f ? Math.max(0, f.hourly.time.findIndex((x) => x >= (c?.time.slice(0, 13) ?? "") + ":00")) : 0;
  const hours = f ? f.hourly.time.slice(start, start + 8).map((tm, i) => ({
    tm, temp: f.hourly.temperature_2m[start + i], code: f.hourly.weather_code[start + i],
  })) : [];

  return (
    <>
      <Glass className="bg-gradient-to-br from-volt/25 via-transparent to-transparent">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-medium text-volt"><Navigation size={15} />{t.myCity}</p>
            <h2 className="mt-1 truncate text-3xl font-semibold">{placeLabel}</h2>
            <p className="mt-1 text-xs text-white/55">
              {manual ? t.manualCity : det?.source === "gps" ? t.viaGps : t.viaIp}
              {!manual && det && det.distKm > 2 && <> · {t.nearestCity}: {cityName(city, lang)} (<span dir="ltr">{num(lang, det.distKm)} km</span>)</>}
            </p>
            {!manual && det && !det.inMorocco && <p className="mt-1 text-xs text-orange-300">{t.outsideMa}</p>}
          </div>
          <button type="button" onClick={onRedetect} className="chip flex shrink-0 items-center gap-2 px-3 py-1.5 text-xs">
            <LocateFixed size={14} />{t.redetect}
          </button>
        </div>

        {approx && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-orange-400/10 px-3 py-2.5 ring-1 ring-orange-300/25">
            <p className="flex min-w-0 flex-1 items-center gap-2 text-sm text-orange-200">
              <AlertTriangle size={16} className="shrink-0" />{t.approxWarn}
            </p>
            <button type="button" onClick={onRedetect} className="chip flex items-center gap-2 px-4 py-2 text-sm font-medium" data-on="true">
              <LocateFixed size={15} />{t.preciseBtn}
            </button>
            <button type="button" onClick={() => setPicker(true)} className="chip flex items-center gap-2 px-4 py-2 text-sm">
              <Search size={15} />{t.notMyCity}
            </button>
          </div>
        )}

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

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-white/40">{t.privacyLoc}</p>
          {!approx && (
            <button type="button" onClick={() => setPicker(true)} className="text-xs font-medium text-volt underline-offset-2 hover:underline">
              {t.notMyCity}
            </button>
          )}
        </div>
      </Glass>
      {pickerEl}
    </>
  );
}
