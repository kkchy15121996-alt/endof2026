import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ClipboardPaste, Copy, Eye, EyeOff } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const panel = "rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]";

export function Toggle({ checked, onChange, label, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; testId: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 text-sm">
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} data-testid={testId}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-emerald-500" : "bg-slate-300"}`}>
        <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
      </button>
      {label}
    </label>
  );
}

/** Text / secret field with show-hide and paste-from-clipboard. Masked values (••) mean "keep the saved one". */
export function TextField({ label, value, onChange, secret = false, placeholder = "", testId, type = "text", hint }: {
  label: string; value: string | number; onChange: (v: string) => void; secret?: boolean; placeholder?: string; testId: string; type?: string; hint?: ReactNode;
}) {
  const [show, setShow] = useState(false);
  async function paste() {
    try { onChange((await navigator.clipboard.readText()).trim()); } catch { toast.error("Clipboard is blocked — paste with Ctrl+V"); }
  }
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex gap-1.5">
        <Input type={secret && !show ? "password" : type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)}
          data-testid={testId} className="font-mono text-[13px]" autoComplete="off" />
        {secret && <button type="button" aria-label={show ? "Hide" : "Show"} onClick={() => setShow(!show)} className="rounded-md border border-slate-200 px-2 text-slate-500 hover:text-slate-900" data-testid={`${testId}-toggle`}>{show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>}
        <button type="button" aria-label="Paste" onClick={() => void paste()} className="rounded-md border border-slate-200 px-2 text-slate-500 hover:text-slate-900" data-testid={`${testId}-paste`}><ClipboardPaste className="size-4" /></button>
      </div>
      {hint && <p className="text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

export function CopyBox({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex gap-1.5">
        <code className="flex-1 truncate rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs" data-testid={testId}>{value}</code>
        <button type="button" onClick={() => { void navigator.clipboard.writeText(value).then(() => toast.success("Copied")); }} className="rounded-md border border-slate-200 px-2 text-slate-500 hover:text-slate-900" data-testid={`${testId}-copy`}><Copy className="size-4" /></button>
      </div>
    </div>
  );
}

export function StatusPill({ status, testId }: { status: string; testId?: string }) {
  const map: Record<string, string> = {
    connected: "bg-emerald-100 text-emerald-800", healthy: "bg-emerald-100 text-emerald-800", demo: "bg-amber-100 text-amber-800",
    unverified: "bg-sky-100 text-sky-800", error: "bg-rose-100 text-rose-700", disconnected: "bg-slate-100 text-slate-500",
  };
  return <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${map[status] ?? map.disconnected}`} data-testid={testId}>{status || "disconnected"}</span>;
}

export function Stat({ label, value, sub, onClick, testId }: { label: string; value: ReactNode; sub?: string; onClick?: () => void; testId: string }) {
  return (
    <button type="button" onClick={onClick} data-testid={testId}
      className={`${panel} p-4 text-left transition-[transform,box-shadow] hover:-translate-y-0.5 hover:shadow-md`}>
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className="mt-1 font-heading text-2xl">{value}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </button>
  );
}

export const randomSecret = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
