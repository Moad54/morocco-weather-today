// Point forecast (map click), cached 30 min per ~1 km rounded coords + model,
// stale served on upstream 429. Clients never call Open-Meteo directly.
import { cached } from "@/lib/serverCache";

export const dynamic = "force-dynamic";
const MODELS = new Set(["best_match", "ecmwf_ifs025", "gfs_seamless", "icon_seamless"]);

export async function GET(req: Request) {
  const u = new URL(req.url);
  const lat = Number(u.searchParams.get("lat")), lon = Number(u.searchParams.get("lon"));
  const model = u.searchParams.get("model") ?? "best_match";
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !MODELS.has(model))
    return Response.json({ error: "bad-params" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const rLat = Math.round(lat * 100) / 100, rLon = Math.round(lon * 100) / 100;
  try {
    const { data, updatedAt, stale } = await cached(`point:${model}:${rLat},${rLon}`, 30 * 60 * 1000, async () => {
      const p = new URLSearchParams({
        latitude: String(rLat), longitude: String(rLon), timezone: "auto", wind_speed_unit: "kmh", forecast_days: "16",
        current: "temperature_2m,apparent_temperature,relative_humidity_2m,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,cloud_cover,weather_code,is_day",
        hourly: "temperature_2m,precipitation,precipitation_probability,weather_code,visibility,cloud_cover",
        daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,rain_sum,snowfall_sum,precipitation_probability_max,wind_gusts_10m_max",
      });
      if (model !== "best_match") p.set("models", model);
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?${p}`, { next: { revalidate: 1800 } });
      if (!r.ok) throw new Error(`open-meteo ${r.status}`);
      const j = await r.json();
      if (!j?.current || typeof j.current.temperature_2m !== "number" || !j.hourly?.time || !j.daily?.time) throw new Error("shape");
      return j;
    });
    return Response.json({ ...data, updatedAt, stale },
      { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400" } });
  } catch {
    return Response.json({ error: "point-unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
