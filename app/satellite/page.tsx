"use client";
import dynamic from "next/dynamic";
const SatelliteDashboard = dynamic(() => import("@/components/SatelliteDashboard"), { ssr: false, loading: () => <div className="skeleton min-h-screen" /> });
export default function SatellitePage() { return <SatelliteDashboard />; }
