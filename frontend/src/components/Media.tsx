import { useRef, useState } from "react";
import { toast } from "sonner";
import { FileText, Loader2, Upload } from "lucide-react";
import { ApiError, apiUpload } from "@/lib/api";
import type { MediaFile, MediaItem } from "@/lib/types";

export function youtubeEmbed(url: string): string | null {
  const m = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
  return m ? `https://www.youtube.com/embed/${m[1]}` : null;
}

export function kindFromType(type: string): string {
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  return "pdf";
}

// Renders one media item: image / video (file or YouTube) / audio / pdf link.
export function MediaView({ item, testid }: { item: MediaItem; testid?: string }) {
  const yt = youtubeEmbed(item.url);
  return (
    <figure className="overflow-hidden rounded-xl border border-slate-200 bg-white" data-testid={testid}>
      {item.kind === "image" && <img src={item.url} alt={item.caption || "media"} className="max-h-[420px] w-full object-contain bg-slate-50" loading="lazy" />}
      {item.kind === "video" && (yt ? (
        <iframe src={yt} title={item.caption || "video"} className="aspect-video w-full" allowFullScreen />
      ) : (
        <video src={item.url} controls preload="metadata" className="w-full bg-black" />
      ))}
      {item.kind === "audio" && <audio src={item.url} controls preload="metadata" className="w-full p-3" />}
      {item.kind === "pdf" && (
        <a href={item.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 p-4 text-sm font-semibold text-sky-700 hover:underline">
          <FileText className="size-5" /> Open PDF
        </a>
      )}
      {item.caption && <figcaption className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">{item.caption}</figcaption>}
    </figure>
  );
}

// Upload button → returns the stored file's public URL via onUploaded.
export function UploadButton({
  onUploaded, accept = "image/*,video/*,audio/*,application/pdf", label = "Upload", testid,
}: {
  onUploaded: (file: MediaFile) => void; accept?: string; label?: string; testid?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 50 * 1024 * 1024) { toast.error("Max 50 MB — use a YouTube link for long videos"); return; }
    setBusy(true);
    try {
      const res = await apiUpload<MediaFile>("/admin/media/upload", f);
      onUploaded(res);
      toast.success(`Uploaded ${f.name}`);
    } catch (err) {
      const detail = err instanceof ApiError ? (err.body as { detail?: string } | null)?.detail : null;
      toast.error(detail ?? "Upload failed");
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = "";
    }
  };
  return (
    <>
      <input ref={ref} type="file" accept={accept} className="hidden" data-testid={testid ? `${testid}-input` : undefined}
        onChange={(e) => void pick(e.target.files?.[0])} />
      <button type="button" data-testid={testid} disabled={busy} onClick={() => ref.current?.click()}
        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-100 disabled:opacity-50">
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />} {busy ? "Uploading…" : label}
      </button>
    </>
  );
}
