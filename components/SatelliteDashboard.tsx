 "use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import Link from "next/link";
import { ArrowLeft, LocateFixed, Minus, Pause, Play, Plus, RotateCcw, Satellite, Search } from "lucide-react";
import { ESRI_ATTRIBUTION, ESRI_DARK_BASE, ESRI_DARK_REF, OSM_ATTRIBUTION, OSM_TILES, WIKIMEDIA_ATTRIBUTION, WIKIMEDIA_TILES } from "@/lib/basemaps";
import { GIBS, daysAgoUTC, gibsUrl, probeGibsLatest, ymdUTC } from "@/lib/gibs";

type Frame = { time: number; path: string };
type RainData = { host: string; generated: number; radar?: { past?: Frame[] } };
type LayerId = "base" | "terra" | "aqua" | "viirs" | "ir" | "wv" | "radar";
const LAYERS: { id: LayerId; label: string; detail: string }[] = [
  { id: "base", label: "Esri Dark Gray", detail: "خريطة أساسية داكنة" },
  { id: "terra", label: "NASA MODIS Terra · True Color", detail: "مرئيات فضائية ملونة حقيقية" },
  { id: "aqua", label: "NASA MODIS Aqua · True Color", detail: "مرئيات فضائية ملونة حقيقية" },
  { id: "viirs", label: "NASA VIIRS SNPP · True Color", detail: "مرئيات فضائية ملونة حقيقية" },
  { id: "ir", label: "NASA MODIS Aqua · Infrared", detail: "الأشعة تحت الحمراء · حرارة قمم السحب" },
  { id: "wv", label: "NASA MODIS Aqua · Water Vapor", detail: "بخار الماء في الغلاف الجوي" },
  { id: "radar", label: "RainViewer · Radar", detail: "رصد الهطول الراداري السابق فقط" },
];
const ymd = ymdUTC;
const fmt = (s:number) => new Date(s*1000).toLocaleString("en-GB",{timeZone:"UTC",dateStyle:"medium",timeStyle:"short"})+" UTC";

export default function SatelliteDashboard() {
  const mapEl = useRef<HTMLDivElement>(null), map = useRef<L.Map|null>(null);
  const base = useRef<L.TileLayer|null>(null), overlay = useRef<L.TileLayer|null>(null);
  const [layer,setLayer] = useState<LayerId>("terra");
  const [latest,setLatest] = useState<string|null>(null);
  const [dayBack,setDayBack] = useState(0);
  const date = latest ? ymd(new Date(Date.parse(latest+"T00:00:00Z")-dayBack*86400000)) : daysAgoUTC(1);
  const [rain,setRain] = useState<RainData|null>(null);
  const [rainError,setRainError] = useState(false);
  const [frame,setFrame] = useState(0);
  const [playing,setPlaying] = useState(false);
  const [opacity,setOpacity] = useState(0.95);
  const [status,setStatus] = useState("جاري تحميل الخريطة...");
  const [lastTile,setLastTile] = useState("");
  const [search,setSearch] = useState("");
  const frames = rain?.radar?.past ?? [];
  const activeFrame = frames[frame];

  useEffect(()=>{
    if(!mapEl.current || map.current) return;
    const m=L.map(mapEl.current,{center:[29.5,-8.5],zoom:5,minZoom:3,maxZoom:10,zoomControl:false});
    map.current=m;
    // Basemap fallback chain Esri → OSM → Wikimedia: never a black map.
    const chain:[string,string][]=[[ESRI_DARK_BASE,ESRI_ATTRIBUTION],[OSM_TILES,OSM_ATTRIBUTION],[WIKIMEDIA_TILES,WIKIMEDIA_ATTRIBUTION]];
    let idx=0,errors=0;
    const addBase=()=>{
      const tl=L.tileLayer(chain[idx][0],{maxZoom:16,attribution:chain[idx][1]});
      tl.on("tileerror",()=>{if(++errors<4||idx>=chain.length-1)return;errors=0;idx++;tl.remove();addBase();});
      tl.addTo(m);base.current=tl;
    };
    addBase();
    L.tileLayer(ESRI_DARK_REF,{maxZoom:16,pane:"overlayPane"}).addTo(m);
    const ro=new ResizeObserver(()=>m.invalidateSize());
    ro.observe(mapEl.current);
    setTimeout(()=>m.invalidateSize(),60);
    return ()=>{ro.disconnect();m.remove();map.current=null;};
  },[]);

  useEffect(()=>{
    const ac=new AbortController();
    fetch("https://api.rainviewer.com/public/weather-maps.json",{signal:ac.signal})
      .then(r=>{if(!r.ok) throw new Error("HTTP");return r.json() as Promise<RainData>;})
      .then(j=>{if(!j?.host || !Array.isArray(j?.radar?.past)) throw new Error("shape");setRain(j);setRainError(false);setFrame(Math.max(0,(j.radar?.past?.length??1)-1));})
      .catch(()=>{setRain(null);setRainError(true);});
    return ()=>ac.abort();
  },[]);

  // GIBS daily products can lag days/weeks: probe the newest date with real imagery per layer.
  useEffect(()=>{
    if(layer==="base"||layer==="radar")return;
    let dead=false; setLatest(null); setDayBack(0);
    probeGibsLatest(GIBS[layer]).then(d=>{if(!dead)setLatest(d);});
    return ()=>{dead=true;};
  },[layer]);

  useEffect(()=>{
    const m=map.current;if(!m)return;
    overlay.current?.remove();overlay.current=null;setLastTile("");
    if(layer==="base"){setStatus("خريطة أساسية · Esri / OpenStreetMap");return;}
    if(layer==="radar"){
      if(!activeFrame){setStatus("بيانات الرادار غير متاحة حالياً");return;}
      const url=`${rain!.host}${activeFrame.path}/256/{z}/{x}/{y}/2/1_0.png`;
      const t=L.tileLayer(url,{opacity,maxNativeZoom:7,maxZoom:10,attribution:'Weather data © <a href="https://www.rainviewer.com/" target="_blank" rel="noreferrer">RainViewer</a>'});
      let loaded=false;
      t.on("tileload",()=>{loaded=true;setStatus("رادار الهطول · إطار سابق · "+fmt(activeFrame.time));});
      t.on("tileerror",()=>{if(!loaded)setStatus("تعذر تحميل إطار الرادار لهذه المنطقة؛ لا يعني ذلك عدم وجود أمطار");});
      t.addTo(m);overlay.current=t;
      return ()=>{t.remove();if(overlay.current===t)overlay.current=null;};
    }
    if(!latest){setStatus("جاري البحث عن أحدث صورة متاحة فعلاً…");return;}
    const g=GIBS[layer];
    const url=gibsUrl(g,date);
    const t=L.tileLayer(url,{opacity,className:"sat-bright",maxNativeZoom:g.max,maxZoom:10,attribution:'Imagery courtesy NASA Global Imagery Browse Services (GIBS)'});
    let loaded=false;
    t.on("tileload",()=>{loaded=true;setStatus(`NASA GIBS · ${LAYERS.find(x=>x.id===layer)?.label} · ${date} (UTC date)`);});
    t.on("tileerror",()=>{if(!loaded)setStatus("لا تتوفر بلاطات لهذه الطبقة/التاريخ أو تعذر الوصول إليها؛ جرّب تاريخاً أقدم");});
    t.addTo(m);overlay.current=t;
    return ()=>{t.remove();if(overlay.current===t)overlay.current=null;};
  },[layer,date,latest,rain,activeFrame,opacity]);

  useEffect(()=>{
    if(!playing || layer==="radar" || !latest)return;
    const id=window.setInterval(()=>setDayBack(v=>(v>=13?0:v+1)),1100);
    return ()=>window.clearInterval(id);
  },[playing,layer,latest]);

  useEffect(()=>{
    if(!playing || layer!=="radar" || frames.length<2)return;
    const id=window.setInterval(()=>setFrame(v=>(v+1)%frames.length),850);
    return ()=>window.clearInterval(id);
  },[playing,frames.length]);

  const currentMeta=useMemo(()=>{
    if(layer==="radar"&&activeFrame)return `وقت إطار الرادار: ${fmt(activeFrame.time)} · آخر توليد للبيانات: ${rain?.generated?fmt(rain.generated):"غير معروف"}`;
    if(layer==="radar")return rainError?"تعذر الاتصال بمصدر الرادار":"لا توجد إطارات رادار";
    if(layer==="base")return "لا توجد بيانات رصد في طبقة الخريطة الأساسية";
    return `تاريخ الصورة المختار: ${date} · وقت الالتقاط التفصيلي غير متاح في طبقة العرض هذه`;
  },[layer,activeFrame,rain,rainError,date]);

  const goMorocco=()=>map.current?.flyTo([29.5,-8.5],5,{duration:1});
  const locate=()=>navigator.geolocation?.getCurrentPosition(p=>map.current?.flyTo([p.coords.latitude,p.coords.longitude],8,{duration:1}),()=>setStatus("تعذر تحديد موقعك؛ تحقق من إذن الموقع"));
  const findCity=()=>{
    const q=search.trim();if(!q)return;
    fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=ar&countryCode=MA&format=json`)
      .then(r=>r.json()).then(j=>{const c=j.results?.[0];if(c)map.current?.flyTo([c.latitude,c.longitude],8,{duration:1});else setStatus("لم يتم العثور على المدينة");})
      .catch(()=>setStatus("تعذر البحث عن المدينة"));
  };

  return <main className="min-h-screen px-3 pb-8 pt-4 sm:px-5 lg:px-8" dir="rtl">
    <div className="mx-auto max-w-[1500px]">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/" className="chip grid h-11 w-11 place-items-center" aria-label="العودة"><ArrowLeft size={18}/></Link>
          <div><p className="text-xs text-sky-300">MOROCCO WEATHER 24</p><h1 className="text-xl font-bold sm:text-2xl">الأقمار الصناعية والرادار</h1></div>
        </div>
        <span className="rounded-full border border-sky-400/30 bg-sky-400/10 px-3 py-2 text-xs text-sky-200">مصادر مفتوحة · بدون مفاتيح مدفوعة</span>
      </header>
      <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="glass overflow-hidden !rounded-3xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 p-3">
            <div className="flex flex-wrap gap-2">
              <button className="chip px-3 py-2 text-xs" onClick={()=>map.current?.zoomIn()}><Plus className="inline" size={14}/> تكبير</button>
              <button className="chip px-3 py-2 text-xs" onClick={()=>map.current?.zoomOut()}><Minus className="inline" size={14}/> تصغير</button>
              <button className="chip px-3 py-2 text-xs" onClick={goMorocco}><RotateCcw className="inline" size={14}/> المغرب</button>
              <button className="chip px-3 py-2 text-xs" onClick={locate}><LocateFixed className="inline" size={14}/> موقعي</button>
            </div>
            <div className="flex gap-2">
              <input value={search} onChange={e=>setSearch(e.target.value)} onKeyDown={e=>e.key==="Enter"&&findCity()} placeholder="ابحث عن مدينة مغربية" className="w-40 rounded-full border border-white/10 bg-black/20 px-3 py-2 text-xs outline-none"/>
              <button className="chip px-3" onClick={findCity} aria-label="بحث"><Search size={15}/></button>
            </div>
          </div>
          <div ref={mapEl} className="h-[58vh] min-h-[390px] w-full sm:h-[680px]" dir="ltr"/>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 p-3 text-xs text-white/70">
            <span>{status}</span><span>التغطية: شمال غرب إفريقيا / مدى الطبقة يختلف حسب المصدر</span>
          </div>
        </div>
        <aside className="space-y-4">
          <section className="glass p-4">
            <h2 className="mb-3 font-semibold">اختيار الطبقة</h2>
            <div className="space-y-2">{LAYERS.map(x=><button key={x.id} onClick={()=>{setLayer(x.id);setPlaying(false);}} className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/10 px-3 py-3 text-start text-sm" data-on={layer===x.id} style={{background:layer===x.id?"rgba(47,139,255,.22)":"rgba(255,255,255,.03)"}}><span>{x.label}<small className="block pt-1 text-xs text-white/45">{x.detail}</small></span>{layer===x.id&&<span className="text-sky-300">●</span>}</button>)}</div>
          </section>
          <section className="glass space-y-3 p-4">
            <h2 className="font-semibold">التاريخ والشفافية</h2>
            {layer==="radar"?<>
              <p className="text-xs text-white/60">أرشيف RainViewer المتاح: حتى ساعتين سابقتين بفواصل 10 دقائق. لا يوجد توقع مستقبلي في واجهة API الحالية.</p>
              <input aria-label="إطار الرادار" type="range" min={0} max={Math.max(0,frames.length-1)} value={Math.min(frame,Math.max(0,frames.length-1))} onChange={e=>setFrame(Number(e.target.value))} className="w-full" disabled={!frames.length}/>
              <div className="flex items-center justify-between gap-2"><button className="chip flex items-center gap-2 px-3 py-2 text-xs" onClick={()=>setPlaying(v=>!v)} disabled={frames.length<2}>{playing?<Pause size={14}/>:<Play size={14}/>} {playing?"إيقاف":"تشغيل"}</button><span className="text-xs text-white/60">{activeFrame?fmt(activeFrame.time):"غير متاح"}</span></div>
            </>:<>
              <label className="block text-xs text-white/65">شريط زمني · آخر 14 يوماً متاحاً (UTC)</label>
              <input aria-label="تاريخ صورة القمر الصناعي" type="range" min={0} max={13} step={1} value={13-dayBack} disabled={!latest}
                onChange={e=>setDayBack(13-Number(e.target.value))} className="w-full"/>
              <div className="flex items-center justify-between gap-2">
                <button className="chip flex items-center gap-2 px-3 py-2 text-xs" onClick={()=>setPlaying(v=>!v)} disabled={!latest}>{playing?<Pause size={14}/>:<Play size={14}/>} {playing?"إيقاف":"تشغيل حركة السحب"}</button>
                <span className="text-xs text-white/60" dir="ltr">{latest?date:"…"}</span>
              </div>
              <input type="date" value={date} max={latest??ymd(new Date())} disabled={!latest}
                onChange={e=>{if(!latest||!e.target.value)return;const diff=Math.round((Date.parse(latest+"T00:00:00Z")-Date.parse(e.target.value+"T00:00:00Z"))/86400000);setDayBack(Math.max(0,Math.min(13,diff)));}}
                className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm"/>
              <p className="text-xs text-white/50">{latest?`أحدث صورة متاحة فعلاً: ${latest} (UTC). منتجات GIBS اليومية قد تتأخر أياماً؛ الحركة هنا يوم-بيوم، ليست بثاً لحظياً.`:"جاري البحث عن أحدث صورة متاحة…"}</p>
            </>}
            <label className="block text-xs text-white/65">شفافية الطبقة: {Math.round(opacity*100)}%</label>
            <input type="range" min="0" max="1" step=".05" value={opacity} onChange={e=>setOpacity(Number(e.target.value))} className="w-full"/>
            <div className="rounded-xl bg-black/20 p-3 text-xs leading-6 text-white/65">{currentMeta}</div>
          </section>
          <section className="glass p-4 text-xs leading-6 text-white/65">
            <h2 className="mb-2 font-semibold text-white">مصادر وقيود البيانات</h2>
            <p>NASA GIBS: صور استشعار عن بعد وليست رادار أمطار. بعض منتجات LANCE قد تظهر خلال نحو 3.5 ساعات، بينما منتجات أخرى تتأخر أكثر.</p>
            <p className="mt-2">RainViewer: بيانات رادار سابقة فقط، التغطية في المغرب غير مضمونة. المناطق التي لا تظهر فيها بيانات لا تعني انعدام المطر.</p>
            <p className="mt-2">إسناد الصور: NASA GIBS / EOSDIS. إسناد الرادار: RainViewer.</p>
          </section>
          <section className="glass p-4">
            <h2 className="mb-2 font-semibold">مراصد إضافية</h2>
            <a className="block py-2 text-sm text-sky-300 underline" href="https://browser.dataspace.copernicus.eu/" target="_blank" rel="noreferrer">Copernicus Browser · Sentinel-2</a>
            <p className="text-xs text-white/50">صور Sentinel-2 مخصصة لرصد سطح الأرض، وليست صور طقس لحظية. استخدام واجهات المعالجة ضمن الحصة المجانية وقد يتطلب حساباً.</p>
            <a className="mt-2 block py-2 text-sm text-sky-300 underline" href="https://view.eumetsat.int/" target="_blank" rel="noreferrer">EUMETView · Meteosat</a>
            <p className="text-xs text-white/50">عارض رسمي للصور؛ لم نضمّن بلاطات غير موثقة أو نفترض حق إعادة نشرها.</p>
          </section>
        </aside>
      </section>
      <p className="mt-4 text-center text-[11px] text-white/40">لوحة رصد تصويري وليست نشرة إنذار رسمية. التفسير الآلي للصور لا يحل محل المديرية العامة للأرصاد الجوية.</p>
    </div>
  </main>;
}
