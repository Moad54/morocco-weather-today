/**
 * Recorded 24-hour temperature extremes for Morocco from real SYNOP stations,
 * via OGIMET's public ranking (gsynext). Server-side only; responses are
 * cached for 1 hour (Next fetch revalidate) so OGIMET sees at most ~1
 * request/hour from this site, and the ranking refreshes itself every day
 * with no manual edits. Values are station-recorded, never model estimates.
 */
export interface RecordRow { rank: number; station: string; ar: string; temp: number }
export interface RecordsData {
  /** End of the 24 h period, ISO UTC (the OGIMET ranking timestamp). */
  periodEnd: string;
  fetchedAt: string;
  source: "OGIMET SYNOP";
  stations: number;
  minima: RecordRow[]; // coldest first
  maxima: RecordRow[]; // warmest first
}

/** Arabic names for Moroccan SYNOP stations as named by OGIMET. */
const AR: Record<string, string> = {
  "Agadir": "أكادير", "Agadir Al Massira": "أكادير المسيرة", "Al Hoceima": "الحسيمة",
  "Benguerir": "بنجرير", "Beni Mellal": "بني ملال", "Bouarfa": "بوعرفة",
  "Casablanca": "الدار البيضاء", "Chefchaouen": "شفشاون", "El Jadida": "الجديدة",
  "Elbrouj": "البروج", "Errachidia": "الرشيدية", "Essaouira": "الصويرة",
  "Fes-Sais": "فاس سايس", "Guelmin": "كلميم", "Ifrane": "إفران",
  "Jerrada": "جرادة", "Kenitra": "القنيطرة", "Khemisset": "الخميسات",
  "Khouribga": "خريبكة", "Larache": "العرائش", "Marrakech": "مراكش",
  "Meknes": "مكناس", "Midelt": "ميدلت", "Mohammedia": "المحمدية",
  "Nador-Aroui": "الناظور العروي", "Nouasseur": "النواصر", "Ouarzazate": "ورزازات",
  "Oujda": "وجدة", "Oujda-Ville": "وجدة المدينة", "Rabat-Sale": "الرباط سلا",
  "Safi": "آسفي", "Saidia": "السعيدية", "Settat": "سطات",
  "Sidi Ifni": "سيدي إفني", "Sidi Slimane": "سيدي سليمان", "Smara": "السمارة",
  "Tan-Tan": "طانطان", "Tanger Aerodrome": "طنجة", "Taroudant": "تارودانت",
  "Tata": "طاطا", "Taza Hammou Meftah": "تازة", "Tetuan / Sania Ramel": "تطوان",
  "Tiznit": "تيزنيت", "Zag": "الزاك",
};

const decode = (s: string) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
   .replace(/&amp;/g, "&").replace(/&nbsp;/g, " ");

function parseSection(lines: string[], header: string): RecordRow[] {
  const start = lines.findIndex((l) => l.startsWith(header));
  if (start < 0) return [];
  const rows: RecordRow[] = [];
  // Skip the "(41 de 41 estaciones)" line between header and first rank.
  let i = start + 1;
  while (i < lines.length && !/^\d+$/.test(lines[i])) i++;
  for (; i + 2 < lines.length; i += 3) {
    const rank = Number(lines[i]);
    const m = lines[i + 2].match(/^(-?[\d.]+)\s*°C$/);
    if (!Number.isInteger(rank) || !m) break;
    const station = lines[i + 1].replace(/\s*\(Morocco\)\s*$/, "").trim();
    rows.push({ rank, station, ar: AR[station] ?? station, temp: Number(m[1]) });
  }
  return rows;
}

export function parseOgimet(html: string, periodEnd: Date): RecordsData | null {
  const text = decode(html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, "|"));
  const lines = text.split("|").map((l) => l.trim()).filter(Boolean);
  const maxima = parseSection(lines, "T. Máxima en 24 horas");
  const minima = parseSection(lines, "T. Mínima en 24 horas");
  if (minima.length < 10 || maxima.length < 10) return null;
  return {
    periodEnd: periodEnd.toISOString(),
    fetchedAt: new Date().toISOString(),
    source: "OGIMET SYNOP",
    stations: Math.max(minima.length, maxima.length),
    minima, maxima,
  };
}

const ogimetUrl = (d: Date) =>
  `https://www.ogimet.com/cgi-bin/gsynext?state=Moro&rank=46&ano=${d.getUTCFullYear()}&mes=${d.getUTCMonth() + 1}&day=${d.getUTCDate()}&hora=${d.getUTCHours()}&Enviar=See`;

/**
 * Latest available ranking: try the current UTC hour, stepping back up to
 * 6 hours until a full station list parses (SYNOP reports land a little
 * after each hour). Each URL is cached 1 h server-side.
 */
export async function fetchRecords(): Promise<RecordsData | null> {
  const now = new Date();
  now.setUTCMinutes(0, 0, 0);
  for (let back = 0; back <= 6; back++) {
    const when = new Date(now.getTime() - back * 3600_000);
    try {
      const res = await fetch(ogimetUrl(when), {
        headers: { "User-Agent": "MoroccoWeather24/1.0 (+https://morocco-weather24.vercel.app)" },
        next: { revalidate: 3600 },
      });
      if (!res.ok) continue;
      const data = parseOgimet(await res.text(), when);
      if (data) return data;
    } catch { /* try an earlier hour */ }
  }
  return null;
}
