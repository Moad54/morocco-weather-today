"use client";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { T } from "@/lib/i18n";
import { useLang } from "@/lib/useLang";
import { LangSwitch } from "@/components/LangSwitch";
import { RecordsSection } from "@/components/RecordsSection";

/** Dedicated page: recorded 24 h temperature extremes, auto-updated hourly. */
export default function RecordsPage() {
  const [lang, setLang] = useLang();
  const t = T[lang];
  return (
    <main className="mx-auto max-w-4xl px-3 pb-16 pt-[calc(env(safe-area-inset-top,0px)+16px)] sm:px-5">
      <div className="mb-5 flex items-center justify-between gap-3">
        <Link href="/" className="chip inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold">
          <ArrowLeft size={16} className="rtl:rotate-180" />{t.back}
        </Link>
        <LangSwitch lang={lang} onLang={setLang} label={t.language} />
      </div>
      <RecordsSection lang={lang} t={t} full />
    </main>
  );
}
