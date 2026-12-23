import { NextResponse } from "next/server";
import { fetchRecords } from "@/lib/records";

/** Recorded 24 h temperature extremes (OGIMET SYNOP stations). Dynamic route
 *  (never cache a build-time failure); the OGIMET fetch itself is cached 1 h
 *  in lib/records, and CDN headers below cache the JSON for 1 h too. */
export const dynamic = "force-dynamic";

export async function GET() {
  const data = await fetchRecords();
  if (!data) return NextResponse.json({ error: "unavailable" }, { status: 502 });
  return NextResponse.json(data, {
    headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
  });
}
