import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { ApiError, apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import type { MediaItem } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MediaView, UploadButton, kindFromType } from "@/components/Media";
import { useMe } from "@/hooks/useMe";

export type FieldType = "bool" | "text" | "textarea" | "number" | "select" | "lines" | "options" | "media" | "file" | "ids";
export interface Field {
  key: string;
  label: string;
  type: FieldType;
  choices?: string[];
  labels?: Record<string, string>;
  required?: boolean;
}

type Row = Record<string, unknown> & { id: string };

function errText(err: unknown): string {
  if (err instanceof ApiError) {
    const d = (err.body as { detail?: unknown } | null)?.detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d) && d[0]) {
      const e = d[0] as { loc?: unknown[]; msg?: string };
      return `${(e.loc ?? []).join(".")}: ${e.msg ?? "invalid"}`;
    }
  }
  return "Save failed";
}

function emptyFor(fields: Field[]): Row {
  const r: Row = { id: "" };
  for (const f of fields) {
    r[f.key] = f.type === "lines" || f.type === "media" || f.type === "ids" ? []
      : f.type === "options" ? ["A", "B", "C", "D"].map((key) => ({ key, text: "" }))
      : f.type === "number" ? 0 : f.type === "select" ? f.choices?.[0] ?? "" : "";
  }
  return r;
}

function FieldInput({ field, value, onChange }: { field: Field; value: unknown; onChange: (v: unknown) => void }) {
  const tid = `admin-field-${field.key}`;
  switch (field.type) {
    case "bool":
      return (
        <label className="flex items-center gap-2 text-sm">
          <input data-testid={tid} type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-rose-600" />
          {field.label}
        </label>
      );
    case "textarea":
      return <Textarea data-testid={tid} className="min-h-[110px]" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
    case "number":
      return <Input data-testid={tid} type="number" value={value === null || value === undefined ? "" : String(value)}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} />;
    case "select":
      return (
        <select data-testid={tid} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}
          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm">
          {field.choices?.map((c) => <option key={c} value={c}>{field.labels?.[c] ?? c}</option>)}
        </select>
      );
    case "lines":
    case "ids":
      return <Textarea data-testid={tid} className="min-h-[90px] font-mono text-xs" placeholder="One per line"
        value={((value as string[]) ?? []).join("\n")} onChange={(e) => onChange(e.target.value.split("\n").map((s) => s.trim()).filter(Boolean))} />;
    case "options": {
      const opts = (value as { key: string; text: string }[]) ?? [];
      return (
        <div className="space-y-2">
          {opts.map((o, i) => (
            <div key={o.key} className="flex items-center gap-2">
              <span className="w-6 font-mono text-sm font-bold text-slate-500">{o.key}</span>
              <Input data-testid={`${tid}-${o.key.toLowerCase()}`} value={o.text}
                onChange={(e) => onChange(opts.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
            </div>
          ))}
        </div>
      );
    }
    case "file":
      return (
        <div className="flex flex-wrap items-center gap-2">
          <Input data-testid={tid} placeholder="Paste a URL (YouTube / image link) or upload" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />
          <UploadButton testid={`${tid}-upload`} onUploaded={(f) => onChange(f.url)} />
        </div>
      );
    case "media": {
      const items = (value as MediaItem[]) ?? [];
      return (
        <div className="space-y-2">
          {items.map((m, i) => (
            <div key={i} className="flex items-center gap-2 rounded-lg border border-slate-200 p-2 text-xs">
              <span className="rounded bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-700">{m.kind}</span>
              <Input className="h-8 text-xs" placeholder="caption" value={m.caption}
                onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)))} />
              <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))} className="text-rose-500"><X className="size-4" /></button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <UploadButton testid={`${tid}-upload`} label="Upload image / video / audio / PDF"
              onUploaded={(f) => onChange([...items, { kind: kindFromType(f.content_type), url: f.url, caption: "" }])} />
            <button type="button" className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600"
              onClick={() => { const url = window.prompt("YouTube or media URL"); if (url) onChange([...items, { kind: "video", url, caption: "" }]); }}>
              + YouTube link
            </button>
          </div>
        </div>
      );
    }
    default:
      return <Input data-testid={tid} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />;
  }
}

// Generic list + create/edit/delete for one admin-managed collection.
export default function CrudSection({
  collection, title, fields, display, preview, rowActions,
}: {
  collection: string; title: string; fields: Field[];
  display: (row: Row) => { primary: string; secondary?: string };
  preview?: (row: Row) => React.ReactNode;
  rowActions?: (row: Row) => React.ReactNode;
}) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const access = useQuery({
    queryKey: ["admin", "access"],
    queryFn: () => apiGet<{ permissions: Record<string, Record<string, boolean>> }>("/admin/access"),
    enabled: me?.role === "manager",
  });
  const permissionModule: Record<string, string> = {
    current_affairs: "current-affairs", questions: "tests", tests: "tests",
    mains_questions: "mains-material", materials: "mains-material",
    boards: "exam-notifications", board_posts: "exam-notifications",
    courses: "courses", products: "store",
  };
  const permitted = (action: string) => me?.role === "admin" || Boolean(access.data?.permissions?.[permissionModule[collection]]?.[action]);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Row | null>(null);
  const key = ["admin", collection];
  const list = useQuery({ queryKey: key, queryFn: () => apiGet<Row[]>(`/admin/content/${collection}`) });

  const save = useMutation({
    mutationFn: (row: Row) => (row.id ? apiPut<Row>(`/admin/content/${collection}/${row.id}`, row) : apiPost<Row>(`/admin/content/${collection}`, row)),
    onSuccess: () => { toast.success("Saved — live on the site"); setEditing(null); qc.invalidateQueries(); },
    onError: (err) => toast.error(errText(err)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiDelete(`/admin/content/${collection}/${id}`),
    onSuccess: () => { toast.success("Deleted"); qc.invalidateQueries({ queryKey: key }); },
    onError: (err) => toast.error(errText(err)),
  });

  const rows = (list.data ?? []).filter((r) => {
    if (!search) return true;
    const d = display(r);
    return `${d.primary} ${d.secondary ?? ""}`.toLowerCase().includes(search.toLowerCase());
  });

  return (
    <section className="space-y-4" data-testid={`admin-section-${collection}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-heading text-2xl text-slate-900">{title} <span className="font-mono text-sm text-slate-400">({list.data?.length ?? 0})</span></h2>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 size-4 text-slate-400" />
            <Input data-testid={`admin-${collection}-search`} className="w-56 pl-8" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {permitted("can_create") && <Button data-testid={`admin-${collection}-add`} className="rounded-full bg-sky-600 hover:bg-sky-700" onClick={() => setEditing(emptyFor(fields))}>
            <Plus className="size-4" /> Add new
          </Button>}
        </div>
      </div>
      {list.isLoading && <p className="text-sm text-slate-400">Loading…</p>}
      <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {rows.map((r) => {
          const d = display(r);
          return (
            <div key={r.id} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50" data-testid={`admin-row-${r.id}`}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-800">{d.primary}</p>
                {d.secondary && <p className="truncate text-xs text-slate-500">{d.secondary}</p>}
              </div>
              {(permitted("can_edit") || permitted("can_create")) && rowActions?.(r)}
              {permitted("can_edit") && <button data-testid={`admin-edit-${r.id}`} onClick={() => setEditing({ ...r })} className="rounded-lg p-2 text-slate-500 hover:bg-sky-50 hover:text-sky-700"><Pencil className="size-4" /></button>}
              {permitted("can_delete") && <button data-testid={`admin-delete-${r.id}`} onClick={() => { if (window.confirm("Delete this permanently?")) remove.mutate(r.id); }}
                className="rounded-lg p-2 text-slate-500 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="size-4" /></button>
              }
            </div>
          );
        })}
        {list.data && rows.length === 0 && <p className="p-6 text-center text-sm text-slate-400">Nothing here yet.</p>}
      </div>

      <Dialog open={editing !== null} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" data-testid="admin-edit-dialog">
          <DialogHeader><DialogTitle className="font-heading">{editing?.id ? "Edit" : "Add"} — {title}</DialogTitle></DialogHeader>
          {editing && (
            <div className="space-y-4">
              {fields.map((f) => (
                <div key={f.key} className="space-y-1.5">
                  <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">{f.label}{f.required ? " *" : ""}</label>
                  <FieldInput field={f} value={editing[f.key]} onChange={(v) => setEditing({ ...editing, [f.key]: v })} />
                </div>
              ))}
              {preview && <div className="rounded-xl border border-dashed border-slate-300 p-3">{preview(editing)}</div>}
              {Array.isArray(editing.media) && (editing.media as MediaItem[]).length > 0 && (
                <div className="grid grid-cols-2 gap-2">{(editing.media as MediaItem[]).map((m, i) => <MediaView key={i} item={m} />)}</div>
              )}
              <Button data-testid="admin-save-button" className="w-full rounded-full bg-emerald-600 hover:bg-emerald-700" disabled={save.isPending} onClick={() => save.mutate(editing)}>
                {save.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
