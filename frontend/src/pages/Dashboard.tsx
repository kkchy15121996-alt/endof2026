import { useState } from "react";
import { toast } from "sonner";
import { apiDelete, apiPost } from "@/lib/api";
import { DashboardExamRecommendations, ExamProfilePanel } from "@/components/ExamEligibility";
import StudentTestStats from "@/components/StudentTestStats";

export default function Dashboard() {
  const [busy, setBusy] = useState(false);
  const share = () => {
    if (!navigator.geolocation) { toast.error("Location sharing is not available in this browser"); return; }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      try {
        await apiPost("/track/location", { latitude: coords.latitude, longitude: coords.longitude });
        toast.success("Approximate location shared with the admin visitor radar");
      } catch {
        toast.error("Could not save your location");
      } finally { setBusy(false); }
    }, (error) => {
      toast.error(error.code === error.PERMISSION_DENIED ? "Allow location access in your browser to share it" : "Could not read your location");
      setBusy(false);
    }, { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 });
  };
  const stop = async () => {
    try { await apiDelete("/track/location"); toast.success("Location sharing stopped"); }
    catch { toast.error("Could not remove the shared location"); }
  };
  return <div className="space-y-5 p-6">
    <h1 className="text-2xl font-bold">Dashboard</h1>
    <ExamProfilePanel />
    <DashboardExamRecommendations />
    <StudentTestStats />
    <section className="max-w-2xl space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold">Optional location sharing</h2>
      <p className="text-sm text-slate-600">Share your approximate device location to appear on the admin visitor radar. Your browser will ask permission first. You can remove it at any time.</p>
      <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={share} className="rounded-full bg-sky-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Getting location…" : "Share my location"}</button>
        <button type="button" onClick={() => void stop()} className="rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold">Stop sharing</button></div>
    </section>
  </div>;
}
