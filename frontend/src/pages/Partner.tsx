import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet, apiPost } from "@/lib/api";
import { useMe } from "@/hooks/useMe";
import { Navigate } from "react-router-dom";
import YoutubeReelImporter from "@/components/YoutubeReelImporter";
import PartnerReelsAnalytics from "@/components/PartnerReelsAnalytics";
import PartnerQuizInspector from "@/components/PartnerQuizInspector";
import SaasOnboardingForm from "@/components/SaasOnboardingForm";
import SectionGuideDock from "@/components/SectionGuideDock";

type PartnerQuizQuestion = { id?: string; question_en:string; question_hi:string; options_en:{key:string;text:string}[]; options_hi:{key:string;text:string}[]; answer_key:string; explanation_en:string; explanation_hi:string };

export default function Partner() {
  const { data: me, isLoading } = useMe();
  const [form, setForm] = useState({ title: "", summary: "", category: "Current Affairs", exam_tags: "SSC,UPSC", media_type: "youtube_short", video_url: "", thumbnail_url: "", source_name: "", source_url: "", teacher_brand: "", teacher_channel_url: "" });
  const [showSaas,setShowSaas]=useState(false);
  const my = useQuery({ queryKey: ["partner", "my-reels"], queryFn: () => apiGet<{ reels: { id: string; title: string; video_url:string; media_type:string; status: string; likes_count: number; comments: { text: string }[]; shares_count: number; quiz_questions?:PartnerQuizQuestion[]; quiz_verification_status?:string; quiz_duration_minutes?:number }[] }>("/partner/my-reels"), enabled: me?.role === "partner" });
  if (isLoading) return null;
  if (!me || me.role !== "partner") return <Navigate to="/login" replace />;
  const submit = async () => {
    await apiPost("/partner/reels", { ...form, exam_tags: form.exam_tags.split(",").map((tag) => tag.trim()).filter(Boolean) });
    await my.refetch();
  };
  return <div className="space-y-6 p-6">
    <h1 className="font-heading text-4xl font-black">Partner Teacher Portal</h1>
    <button onClick={()=>setShowSaas(value=>!value)} className="rounded-full border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-bold text-indigo-700">White-Label Domain & SaaS Plan</button>
    {showSaas&&<SaasOnboardingForm/>}
    <PartnerReelsAnalytics />
    <SectionGuideDock sectionKey="partner-analytics" />
    <YoutubeReelImporter endpoint="/partner/reels/import-youtube" onImported={() => void my.refetch()} />
    <SectionGuideDock sectionKey="partner-import" />
    <div className="rounded-3xl border bg-white p-5"><h2 className="font-heading text-xl">Submit a Reel</h2><div className="mt-4 grid gap-3 md:grid-cols-2">{(Object.keys(form) as (keyof typeof form)[]).map((key) => <label key={key} className="text-xs font-bold">{key.replace(/_/g, " ")}<input value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} className="mt-1 h-10 w-full border px-3 text-sm"/></label>)}</div><button onClick={() => void submit()} className="mt-4 rounded-full bg-indigo-600 px-5 py-2 text-sm font-bold text-white">Submit for Approval</button></div>
    <section className="rounded-3xl border bg-white p-5"><h2 className="font-heading text-xl">My Reel Engagement & Quiz Verification</h2><div className="mt-4 grid gap-3 md:grid-cols-2">{(my.data?.reels ?? []).map((reel) => <div key={reel.id} className="rounded-2xl border p-4"><b>{reel.title}</b><p className="text-xs text-slate-500">{reel.status} · {reel.quiz_questions?.length ?? 0} questions</p><p className="mt-2 text-sm">Likes {reel.likes_count} · Comments {reel.comments.length} · Shares {reel.shares_count}</p><PartnerQuizInspector reel={reel} onSaved={()=>void my.refetch()}/></div>)}</div></section>
    <SectionGuideDock sectionKey="partner-publish" />
    <SectionGuideDock sectionKey="partner" />
  </div>;
}
