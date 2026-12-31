import { useEffect, useState } from "react";
import { Smartphone } from "lucide-react";
import { usePublicSiteSettings } from "@/hooks/useSite";
import { apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

function validHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname);
  } catch {
    return false;
  }
}

async function verifyApk(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { method: "HEAD", redirect: "follow", cache: "no-store" });
    const size = Number(response.headers.get("content-length") || 0);
    const type = (response.headers.get("content-type") || "").toLowerCase();
    return response.ok && size > 100_000 && (type.includes("application/vnd.android.package-archive") || type.includes("application/octet-stream"));
  } catch {
    return false;
  }
}

export function InstallAppButton({ compact = false, dark = false }: { compact?: boolean; dark?: boolean }) {
  const { data: siteSettings } = usePublicSiteSettings();
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  useEffect(() => {
    const capturePrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", capturePrompt);
    return () => window.removeEventListener("beforeinstallprompt", capturePrompt);
  }, []);

  useEffect(() => {
    let active = true;
    const configuredUrl = siteSettings?.android_apk_url?.trim() || "";
    const candidates = validHttpsUrl(configuredUrl)
      ? [configuredUrl]
      : ["/downloads/kapaglobal.apk"];
    void Promise.all(candidates.map(async (url) => ({ url, valid: await verifyApk(url) }))).then((results) => {
      if (!active) return;
      const verified = results.find((result) => result.valid)?.url;
      setDownloadUrl(verified || (validHttpsUrl(configuredUrl) ? configuredUrl : null));
    });
    return () => { active = false; };
  }, [siteSettings?.android_apk_url]);

  const triggerDownload = (url: string) => {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "KapaGlobal.apk";
    anchor.rel = "noopener";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    void apiPost("/app/download-hit", {}).catch((error: unknown) => {
      console.error("APK download hit could not be recorded", error);
    });
  };

  const onInstallClick = async () => {
    const configuredUrl = siteSettings?.android_apk_url?.trim() || "";
    if (validHttpsUrl(configuredUrl)) {
      triggerDownload(configuredUrl);
      return;
    }
    if (downloadUrl) {
      triggerDownload(downloadUrl);
      return;
    }
    if (installPrompt) {
      try {
        await installPrompt.prompt();
        const choice = await installPrompt.userChoice;
        setInstallPrompt(null);
        if (choice.outcome === "dismissed") setHelpOpen(true);
      } catch (error) {
        console.error("Could not start the app installation prompt", error);
        setHelpOpen(true);
      }
      return;
    }
    setHelpOpen(true);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={compact ? "sm" : "default"}
        className={dark ? "rounded-full border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white" : "rounded-full border-indigo-200 text-indigo-700 hover:bg-indigo-50"}
        onClick={() => void onInstallClick()}
        data-testid="install-app-button"
      >
        <Smartphone className="size-4" />
        {compact ? "Get App" : "Download Android App"}
      </Button>
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Install KapaGlobal</DialogTitle>
            <DialogDescription>Add the live KapaGlobal app to your Android home screen.</DialogDescription>
          </DialogHeader>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
            <li>Open kapaglobal.in in Chrome on Android.</li>
            <li>Open the browser menu and choose “Install app” or “Add to Home screen”.</li>
            <li>Confirm to add KapaGlobal to your home screen.</li>
          </ol>
          <p className="text-xs text-slate-500">If Chrome does not offer installation, use the browser menu fallback above. iOS users can use Share → Add to Home Screen.</p>
        </DialogContent>
      </Dialog>
    </>
  );
}
