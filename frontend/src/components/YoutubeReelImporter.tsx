import { useState } from "react";
import { RefreshCw, Youtube } from "lucide-react";
import { toast } from "sonner";
import { ApiError, apiPost } from "@/lib/api";

const categories = ["Current Affairs", "Quick Tricks", "Exam Alerts", "Polity"];

export default function YoutubeReelImporter({ endpoint, adminMode = false, onImported }: {
  endpoint: "/admin/reels/import-youtube" | "/partner/reels/import-youtube";
  adminMode?: boolean;
  onImported?: () => void;
}) {
  const [source, setSource] = useState("");
  const [category, setCategory] = useState(categories[0]);
  const [tags, setTags] = useState("SSC, UPSC");
  const [teacherName, setTeacherName] = useState("");
  const [teacherBrand, setTeacherBrand] = useState("");
  const [channelUrl, setChannelUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const runImport = async () => {
    if (!source.trim()) return toast.error("Paste a YouTube video, channel, handle, or playlist URL/ID");
    setNotice(null);
    setBusy(true);
    try {
      const result = await apiPost<{ imported_count: number; skipped_duplicates: number; channel_id: string; message: string }>(endpoint, {
        source: source.trim(), category, exam_tags: tags.split(",").map((tag) => tag.trim()).filter(Boolean),
        teacher_name: teacherName, teacher_brand: teacherBrand, teacher_channel_url: channelUrl,
      });
      const text = `${result.message} · ${result.skipped_duplicates} duplicates skipped${result.channel_id ? ` · Channel ${result.channel_id}` : ""}`;
      setNotice({ ok: true, text });
      toast.success(text);
      onImported?.();
    } catch (error) {
      const detail = error instanceof ApiError && typeof error.body === "object" && error.body !== null && "detail" in error.body ? String((error.body as { detail: unknown }).detail) : error instanceof Error ? error.message : "YouTube import failed";
      setNotice({ ok: false, text: detail });
      toast.error(detail);
    } finally {
      setBusy(false);
    }
  };

  return <section className="rounded-2xl border border-rose-200 bg-gradient-to-br from-rose-50 to-white p-4" data-testid="youtube-reel-importer">
    <div className="flex items-start gap-3"><div className="rounded-xl bg-rose-600 p-2 text-white"><Youtube className="size-5"/></div><div><h3 className="font-heading text-lg font-bold">YouTube Quick Add & Channel Sync</h3><p className="mt-1 text-xs text-slate-600">Paste a video/Short, UC channel ID, @handle, or PL playlist ID. Videos stream from YouTube; no media files are stored here.</p></div></div>
    <div className="mt-4 grid gap-3 md:grid-cols-2">
      <label className="text-xs font-semibold md:col-span-2">YouTube URL or channel / playlist ID<input value={source} onChange={(e) => setSource(e.target.value)} placeholder="youtube.com/shorts/… · @handle · UC… · PL…" className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm"/></label>
      <label className="text-xs font-semibold">Exam category<select value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm">{categories.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label className="text-xs font-semibold">Exam tags<input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="SSC, UPSC" className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm"/></label>
      {adminMode && <><label className="text-xs font-semibold">Teacher name<input value={teacherName} onChange={(e) => setTeacherName(e.target.value)} className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm" placeholder="Teacher / channel name"/></label><label className="text-xs font-semibold">Teacher brand<input value={teacherBrand} onChange={(e) => setTeacherBrand(e.target.value)} className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm" placeholder="Channel brand"/></label><label className="text-xs font-semibold md:col-span-2">Channel link<input value={channelUrl} onChange={(e) => setChannelUrl(e.target.value)} className="mt-1 h-10 w-full rounded-lg border bg-white px-3 text-sm" placeholder="https://www.youtube.com/@…"/></label></>}
    </div>
    <button type="button" disabled={busy} onClick={() => void runImport()} className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-full bg-rose-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm disabled:cursor-wait disabled:opacity-60"><RefreshCw className={`size-4 ${busy ? "animate-spin" : ""}`}/>{busy ? "Fetching & syncing…" : "Import / Refresh YouTube"}</button>
    {notice && <div role="status" className={`mt-3 rounded-xl border p-3 text-sm font-bold ${notice.ok ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-rose-300 bg-rose-50 text-rose-900"}`}>{notice.ok ? "✓ " : "Import failed: "}{notice.text}</div>}
  </section>;
}
