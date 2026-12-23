// All 76 cities in ONE multi-location Open-Meteo request, shared by every
// visitor: 30 min server cache + CDN s-maxage/SWR, stale served on 429.
// Browsers must never call Open-Meteo directly for cities (quota burn).
import { CITIES } from "@/lib/cities";
import { Forecast, citiesParams, isForecast } from "@/lib/weather";
import { cached } from "@/lib/serverCache";

export const dynamic = "force-dynamic";

async function upstream(): Promise<Forecast[]> {
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?${citiesParams()}`, {
    next: { revalidate: 1800 },
  });
  if (!r.ok) throw new Error(`open-meteo ${r.status}`);
  const j: unknown = await r.json();
  const list: unknown[] = Array.isArray(j) ? j : [j];
  if (list.length !== CITIES.length || !list.every(isForecast)) throw new Error("shape");
  return list as Forecast[];
}

export async function GET() {
  try {
    const { data, updatedAt, stale } = await cached("cities", 30 * 60 * 1000, upstream);
    return Response.json(
      { forecasts: data, updatedAt, stale },
      { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400" } },
    );
  } catch {
    return Response.json({ error: "cities-unavailable" }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
