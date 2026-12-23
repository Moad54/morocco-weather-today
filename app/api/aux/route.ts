// Marine (waves) / air-quality (dust) hourly grids, server-cached 2 h and
// shared by all visitors — previously every browser fetched 210 locations
// directly from Open-Meteo, burning the free quota per visitor.
import { cached } from "@/lib/serverCache";

export const dynamic = "force-dynamic";
const G = { lat0: 20, lat1: 36.5, lon0: -18, lon1: 0, nLat: 14, nLon: 15 };
const SRC = {
  marine: { host: "marine-api", path: "marine", varName: "wave_height" },
  air: { host: "air-quality-api", path: "air-quality", varName: "dust" },
} as const;

export async function GET(req: Request) {
  const source = new URL(req.url).searchParams.get("source") ?? "";
  if (!(source in SRC))
    return Response.json({ error: "bad-params" }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const { host, path, varName } = SRC[source as keyof typeof SRC];
  try {
    const { data, updatedAt, stale } = await cached(`aux:${source}`, 2 * 3600 * 1000, async () => {
      const latitude: string[] = [], longitude: string[] = [];
      for (let r = 0; r < G.nLat; r++) for (let c = 0; c < G.nLon; c++) {
        latitude.push((G.lat1 - ((G.lat1 - G.lat0) * r) / (G.nLat - 1)).toFixed(3));
        longitude.push((G.lon0 + ((G.lon1 - G.lon0) * c) / (G.nLon - 1)).toFixed(3));
      }
      const chunk = async (lats: string[], lons: string[]) => {
        const p = new URLSearchParams({
          latitude: lats.join(","), longitude: lons.join(","), hourly: varName,
          forecast_days: "4", past_days: "1", timezone: "Africa/Casablanca",
        });
        const r = await fetch(`https://${host}.open-meteo.com/v1/${path}?${p}`, { next: { revalidate: 7200 } });
        if (!r.ok) throw new Error(`open-meteo ${r.status}`);
        const j: unknown = await r.json();
        return (Array.isArray(j) ? j : [j]) as { hourly?: Record<string, (number | null)[] | string[]> }[];
      };
      const rows = (await Promise.all([0, 70, 140].map((i) => chunk(latitude.slice(i, i + 70), longitude.slice(i, i + 70))))).flat();
      if (rows.length !== latitude.length || !rows[0]?.hourly?.time) throw new Error("shape");
      const times = rows[0].hourly!.time as string[];
      const series = times.map((_, h) => rows.map((x) => {
        const v = (x.hourly?.[varName] as (number | null)[] | undefined)?.[h];
        return typeof v === "number" && Number.isFinite(v) ? v : null;
      }));
      return { model: source, group: source, ...G, times, vars: { [varName]: series } };
    });
    return Response.json({ ...data, updatedAt, stale },
      { headers: { "Cache-Control": "public, s-maxage=7200, stale-while-revalidate=86400" } });
  } catch {
    return Response.json({ error: "aux-unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
