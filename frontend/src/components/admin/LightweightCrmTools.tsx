import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Save } from "lucide-react";
import { toast } from "sonner";
import { ApiError, apiGet, apiPut } from "@/lib/api";
import { usePublicSiteSettings } from "@/hooks/useSite";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type ExportRecord = Record<string, unknown>;
type CrmExport = {
  exported_at: string;
  per_section_limit: number;
  [section: string]: unknown;
};

const SHEETS_SCRIPT = `function doPost(e) {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  const data = JSON.parse(e.postData.contents || "{}");
  const headers = ["Received At", "Type", "Name", "Email", "Phone", "Brand", "Lead Type", "City", "Organization", "Details", "Order ID", "Status", "Payload JSON"];
  if (sheet.getLastRow() === 0) sheet.appendRow(headers);
  const values = [
    new Date(), data.kind || "", data.name || "", data.email || "", data.phone || "", data.brand || "", data.lead_type || "", data.city || "", data.organization || "", data.details || "", data.order_id || "", data.status || "", JSON.stringify(data)
  ];
  sheet.appendRow(values);
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}`;

function downloadFile(filename: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value: unknown): string {
  const text = value == null ? "" : typeof value === "string" ? value : JSON.stringify(value) ?? String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function exportCsv(payload: CrmExport): string {
  const records = Object.entries(payload)
    .filter(([, value]) => Array.isArray(value))
    .flatMap(([section, value]) => (value as ExportRecord[]).map((record) => ({ record_type: section, ...record })));
  const headers = Array.from(new Set(["record_type", ...records.flatMap((record) => Object.keys(record))]));
  return [
    headers.map(csvCell).join(","),
    ...records.map((record) => headers.map((header) => csvCell(record[header])).join(",")),
  ].join("\r\n");
}

export default function LightweightCrmTools() {
  const queryClient = useQueryClient();
  const { data: settings } = usePublicSiteSettings();
  const [webhookUrl, setWebhookUrl] = useState("");
  useEffect(() => setWebhookUrl(settings?.crm_google_webhook_url ?? ""), [settings?.crm_google_webhook_url]);

  const saveWebhook = useMutation({
    mutationFn: () => apiPut("/admin/site-settings", { crm_google_webhook_url: webhookUrl.trim() }),
    onSuccess: () => {
      toast.success("Google Sheets webhook saved");
      void queryClient.invalidateQueries({ queryKey: ["site-settings"] });
    },
    onError: (error) => {
      const detail = error instanceof ApiError && typeof error.body === "object" && error.body && "detail" in error.body
        ? String(error.body.detail)
        : "";
      toast.error(detail || (error instanceof Error ? error.message : "Could not save the webhook URL"));
    },
  });
  const exportRequest = useMutation({
    mutationFn: () => apiGet<CrmExport>("/admin/crm/offline-export"),
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not prepare the offline export"),
  });
  const getExport = async () => exportRequest.data ?? await exportRequest.mutateAsync();

  const copyScript = async () => {
    try {
      await navigator.clipboard.writeText(SHEETS_SCRIPT);
      toast.success("Google Sheets script copied");
    } catch {
      toast.error("Clipboard access is unavailable in this browser");
    }
  };

  const downloadJson = async () => {
    let payload: CrmExport;
    try {
      payload = await getExport();
    } catch {
      return;
    }
    try {
      downloadFile("kapaglobal-crm-backup.json", JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not download the JSON backup");
    }
  };
  const downloadCsv = async () => {
    let payload: CrmExport;
    try {
      payload = await getExport();
    } catch {
      return;
    }
    try {
      downloadFile("kapaglobal-crm-export.csv", exportCsv(payload), "text/csv;charset=utf-8");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not download the CSV export");
    }
  };

  return (
    <section className="space-y-5" data-testid="admin-lightweight-crm">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><FileSpreadsheet className="size-5" /></span>
          <div className="min-w-0 flex-1">
            <h2 className="font-heading text-lg font-black">Google Sheets / Drive sync</h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">Lead, partner pitch and print-order forms can send a minimal row directly from the browser. The form’s normal submission still uses the existing KapaGlobal workflow; payout details and cloud-file URLs are never forwarded.</p>
            <label className="mt-4 block text-xs font-bold text-slate-700">Deployed Apps Script Web App URL
              <Input value={webhookUrl} onChange={(event) => setWebhookUrl(event.target.value)} placeholder="https://script.google.com/macros/s/.../exec" className="mt-1.5" inputMode="url" />
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" disabled={saveWebhook.isPending} onClick={() => saveWebhook.mutate()} className="rounded-xl"><Save className="mr-2 size-4" />{saveWebhook.isPending ? "Saving…" : "Save webhook"}</Button>
              <Button type="button" variant="outline" onClick={() => void copyScript()} className="rounded-xl">Copy 12-Line Google Sheet Script 📋</Button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">Paste the script in the target Sheet’s Apps Script editor, deploy it as a Web App with access set to “Anyone”, then paste the deployed URL here. Browser security prevents reading the script’s response, so forwarding is best-effort.</p>
          </div>
        </div>
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="font-heading text-lg font-black">Offline CRM downloads</h2>
        <p className="mt-1 text-sm text-slate-600">Data is queried only after you click a download. Passwords, payout details, payment signatures and uploaded file URLs are excluded. Each section is capped at {exportRequest.data?.per_section_limit ?? 10000} records.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={exportRequest.isPending} onClick={() => void downloadCsv()} className="rounded-xl"><Download className="mr-2 size-4" />{exportRequest.isPending ? "Preparing…" : "Download Leads Excel/CSV"}</Button>
          <Button type="button" variant="outline" disabled={exportRequest.isPending} onClick={() => void downloadJson()} className="rounded-xl"><Download className="mr-2 size-4" />Download Offline Backup JSON</Button>
        </div>
      </div>
    </section>
  );
}
