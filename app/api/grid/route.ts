// Server-cached Open-Meteo hourly forecast grid over Morocco and surroundings.
// One upstream request per model+group per 30 min is shared by all visitors (Next data cache + CDN).
// Values are model forecasts, not station observations. Nulls are preserved where a model lacks a variable.
export const dynamic = "force-dynamic";

const MODELS = new Set(["best_match", "ecmwf_ifs025", "gfs_seamless", "icon_seamless"]);
const GROUPS: Record<string, string[]> = {
  main: ["temperature_2m", "precipitation", "cloud_cover", "wind_speed_10m", "wind_direction_10m"],
  extra: ["apparent_temperature", "snowfall", "wind_gusts_10m", "pressure_msl", "relative_humidity_2m", "visibility"],
  upper: ["snow_depth", "freezing_level_height", "cape", "weather_code"],
};
// Rows run north -> south (row 0 = lat1), columns west -> east.
const G = { lat0: 20, lat1: 36.5, lon0: -18, lon1: 0, nLat: 14, nLon: 15 };

export async function GET(req: Request) {
  const url = new URL(req.url);
  const model = url.searchParams.get("model") ?? "best_match";
  const group = url.searchParams.get("group") ?? "main";
  if (!MODELS.has(model) || !(group in GROUPS)) {
    return Response.json({ error: "bad-params" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  const vars = GROUPS[group];
  const latitude: string[] = [], longitude: string[] = [];
  for (let r = 0; r < G.nLat; r++)
    for (let c = 0; c < G.nLon; c++) {
      latitude.push((G.lat1 - ((G.lat1 - G.lat0) * r) / (G.nLat - 1)).toFixed(3));
      longitude.push((G.lon0 + ((G.lon1 - G.lon0) * c) / (G.nLon - 1)).toFixed(3));
    }
  const p = new URLSearchParams({
    latitude: latitude.join(","), longitude: longitude.join(","),
    hourly: vars.join(","), forecast_days: "4",
    timezone: "Africa/Casablanca", wind_speed_unit: "kmh",
  });
  if (model !== "best_match") p.set("models", model);
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?${p}`, { next: { revalidate: 1800 } });
    if (!r.ok) throw new Error("upstream");
    const j: unknown = await r.json();
    const rows = (Array.isArray(j) ? j : [j]) as { hourly?: Record<string, (number | null)[] | string[]> }[];
    if (rows.length !== latitude.length || !rows.every((x) => x.hourly && Array.isArray(x.hourly.time))) throw new Error("shape");
    const times = rows[0].hourly!.time as string[];
    const out: Record<string, (number | null)[][]> = {};
    for (const v of vars) {
      out[v] = times.map((_, h) =>
        rows.map((x) => {
          const a = x.hourly![v] as (number | null)[] | undefined;
          const val = a ? a[h] : null;
          return typeof val === "number" && Number.isFinite(val) ? Math.round(val * 100) / 100 : null;
        }),
      );
    }
    return Response.json(
      { model, group, ...G, times, vars: out },
      { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=3600" } },
    );
  } catch {
    return Response.json({ error: "grid-unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
