// Windy-style map layer definitions. Every layer is backed by a real free data source:
// Open-Meteo forecast grids (model data), Open-Meteo Marine / Air Quality, NASA GIBS satellite, RainViewer radar.
export type LayerId =
  | "temp" | "feels" | "rain" | "snow" | "wind" | "gusts" | "pressure" | "clouds"
  | "humidity" | "fog" | "snowdepth" | "waves" | "dust" | "satellite" | "radar" | "freezing" | "storm";

export type GridGroup = "main" | "extra" | "upper";
export interface LayerDef {
  id: LayerId;
  var?: string;
  group?: GridGroup;
  unit: string;
  /** Ascending [value, color] stops; colors are #rrggbb or rgba(r,g,b,a). */
  scale: [number, string][];
  legendMin: number;
  legendMax: number;
  decimals: number;
  source: "grid" | "marine" | "air" | "gibs" | "rainviewer";
}

const TEMP: [number, string][] = [
  [-10, "#7b2d8b"], [-5, "#3b4cc0"], [0, "#2f8bff"], [5, "#23b5d3"], [10, "#2ecc71"],
  [15, "#a3d653"], [20, "#f7e463"], [25, "#f5a623"], [30, "#f27059"], [35, "#d73027"], [40, "#a50026"], [45, "#67001f"],
];

export const LAYERS: LayerDef[] = [
  { id: "temp", var: "temperature_2m", group: "main", unit: "°C", scale: TEMP, legendMin: -10, legendMax: 45, decimals: 0, source: "grid" },
  { id: "feels", var: "apparent_temperature", group: "extra", unit: "°C", scale: TEMP, legendMin: -10, legendMax: 45, decimals: 0, source: "grid" },
  { id: "rain", var: "precipitation", group: "main", unit: "mm", legendMin: 0, legendMax: 20, decimals: 1, source: "grid",
    scale: [[0, "rgba(0,0,0,0)"], [0.1, "rgba(120,200,255,.45)"], [1, "rgba(60,150,255,.65)"], [3, "rgba(40,220,160,.75)"], [6, "rgba(250,220,60,.85)"], [10, "rgba(250,140,40,.9)"], [20, "rgba(220,40,60,.95)"]] },
  { id: "snow", var: "snowfall", group: "extra", unit: "cm", legendMin: 0, legendMax: 5, decimals: 1, source: "grid",
    scale: [[0, "rgba(0,0,0,0)"], [0.1, "rgba(200,225,255,.5)"], [0.5, "rgba(150,190,255,.7)"], [1.5, "rgba(110,140,255,.85)"], [3, "rgba(180,110,255,.9)"], [5, "rgba(255,110,200,.95)"]] },
  { id: "wind", var: "wind_speed_10m", group: "main", unit: "km/h", legendMin: 0, legendMax: 80, decimals: 0, source: "grid",
    scale: [[0, "#2c7fb8"], [10, "#41b6c4"], [20, "#a1dab4"], [30, "#ffff8c"], [45, "#fdae61"], [60, "#f46d43"], [80, "#a50026"]] },
  { id: "gusts", var: "wind_gusts_10m", group: "extra", unit: "km/h", legendMin: 0, legendMax: 120, decimals: 0, source: "grid",
    scale: [[0, "#2c7fb8"], [20, "#41b6c4"], [40, "#a1dab4"], [60, "#ffff8c"], [80, "#fdae61"], [100, "#f46d43"], [120, "#a50026"]] },
  { id: "pressure", var: "pressure_msl", group: "extra", unit: "hPa", legendMin: 980, legendMax: 1040, decimals: 0, source: "grid",
    scale: [[980, "#7b2d8b"], [995, "#3b4cc0"], [1005, "#23b5d3"], [1013, "#2ecc71"], [1022, "#f7e463"], [1032, "#f27059"], [1040, "#a50026"]] },
  { id: "clouds", var: "cloud_cover", group: "main", unit: "%", legendMin: 0, legendMax: 100, decimals: 0, source: "grid",
    scale: [[0, "rgba(0,0,0,0)"], [20, "rgba(200,215,235,.25)"], [50, "rgba(200,215,235,.55)"], [80, "rgba(220,230,245,.8)"], [100, "rgba(240,245,255,.95)"]] },
  { id: "humidity", var: "relative_humidity_2m", group: "extra", unit: "%", legendMin: 0, legendMax: 100, decimals: 0, source: "grid",
    scale: [[0, "#d73027"], [20, "#fdae61"], [40, "#ffff8c"], [60, "#a1dab4"], [80, "#41b6c4"], [100, "#2c7fb8"]] },
  // Fog layer shows visibility: low visibility (dense fog) is opaque, clear air transparent.
  { id: "fog", var: "visibility", group: "extra", unit: "m", legendMin: 0, legendMax: 20000, decimals: 0, source: "grid",
    scale: [[0, "rgba(235,240,250,.95)"], [1000, "rgba(220,230,245,.85)"], [4000, "rgba(200,215,235,.55)"], [10000, "rgba(200,215,235,.2)"], [20000, "rgba(0,0,0,0)"]] },
  { id: "snowdepth", var: "snow_depth", group: "upper", unit: "m", legendMin: 0, legendMax: 1, decimals: 2, source: "grid",
    scale: [[0, "rgba(0,0,0,0)"], [0.02, "rgba(200,225,255,.55)"], [0.15, "rgba(150,190,255,.75)"], [0.4, "rgba(110,140,255,.88)"], [1, "rgba(180,110,255,.95)"]] },
  { id: "waves", var: "wave_height", unit: "m", legendMin: 0, legendMax: 4, decimals: 1, source: "marine",
    scale: [[0, "#2c7fb8"], [0.5, "#41b6c4"], [1, "#a1dab4"], [1.8, "#ffff8c"], [2.6, "#fdae61"], [4, "#d73027"]] },
  { id: "dust", var: "dust", unit: "µg/m³", legendMin: 0, legendMax: 500, decimals: 0, source: "air",
    scale: [[0, "rgba(0,0,0,0)"], [20, "rgba(240,220,150,.4)"], [80, "rgba(230,190,100,.65)"], [200, "rgba(210,140,60,.85)"], [500, "rgba(160,80,30,.95)"]] },
  { id: "satellite", unit: "", scale: [], legendMin: 0, legendMax: 0, decimals: 0, source: "gibs" },
  { id: "radar", unit: "", scale: [], legendMin: 0, legendMax: 0, decimals: 0, source: "rainviewer" },
  { id: "freezing", var: "freezing_level_height", group: "upper", unit: "m", legendMin: 0, legendMax: 4500, decimals: 0, source: "grid",
    scale: [[0, "#3b4cc0"], [1000, "#2f8bff"], [2000, "#23b5d3"], [3000, "#2ecc71"], [3800, "#f7e463"], [4500, "#f27059"]] },
  // Thunderstorm potential from model CAPE (convective available potential energy).
  { id: "storm", var: "cape", group: "upper", unit: "J/kg", legendMin: 0, legendMax: 2500, decimals: 0, source: "grid",
    scale: [[0, "rgba(0,0,0,0)"], [100, "rgba(150,220,120,.4)"], [500, "rgba(250,220,60,.65)"], [1000, "rgba(250,140,40,.8)"], [1800, "rgba(220,40,60,.9)"], [2500, "rgba(160,40,200,.95)"]] },
];

export const layerDef = (id: LayerId): LayerDef => LAYERS.find((l) => l.id === id) ?? LAYERS[0];

/** Numerical weather models freely available through Open-Meteo. Resolution is the model's nominal grid spacing. */
export const MODELS = [
  { id: "best_match", label: "Best match", res: "~2–11 km" },
  { id: "ecmwf_ifs025", label: "ECMWF IFS", res: "25 km" },
  { id: "gfs_seamless", label: "GFS", res: "13–25 km" },
  { id: "icon_seamless", label: "ICON", res: "7–13 km" },
] as const;
export type ModelId = (typeof MODELS)[number]["id"];

function parseColor(c: string): [number, number, number, number] {
  if (c.startsWith("#")) {
    const n = parseInt(c.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const [r, g, b, a] = m[1].split(",").map((s) => parseFloat(s));
    return [r, g, b, Math.round((a ?? 1) * 255)];
  }
  return [0, 0, 0, 0];
}

/** Interpolated RGBA (0–255) for a value on a layer scale. */
export function colorAt(scale: [number, string][], v: number): [number, number, number, number] {
  if (!scale.length) return [0, 0, 0, 0];
  if (v <= scale[0][0]) return parseColor(scale[0][1]);
  const last = scale[scale.length - 1];
  if (v >= last[0]) return parseColor(last[1]);
  for (let i = 1; i < scale.length; i++) {
    if (v <= scale[i][0]) {
      const [v0, c0] = scale[i - 1], [v1, c1] = scale[i];
      const f = (v - v0) / (v1 - v0);
      const a = parseColor(c0), b = parseColor(c1);
      return [0, 1, 2, 3].map((k) => Math.round(a[k] + (b[k] - a[k]) * f)) as [number, number, number, number];
    }
  }
  return parseColor(last[1]);
}

export const cssColor = (scale: [number, string][], v: number): string => {
  const [r, g, b, a] = colorAt(scale, v);
  return `rgba(${r},${g},${b},${(a / 255).toFixed(2)})`;
};
