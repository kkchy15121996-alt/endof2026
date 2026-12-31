import { Navigate, Routes, Route, useLocation, useSearchParams } from "react-router-dom";
import { useEffect } from "react";
import AppShell, { PageLoader } from "@/components/AppShell";
import RequireAuth, { RequireAdmin, RequirePartner } from "@/components/RequireAuth";
import Landing from "@/pages/Landing";
import ResetPassword from "@/pages/ResetPassword";
import Login from "@/pages/Login";
import Dashboard from "@/pages/Dashboard";
import CurrentAffairs from "@/pages/CurrentAffairs";
import PyqPractice from "@/pages/PyqPractice";
import TestSeries from "@/pages/TestSeries";
import TestTake from "@/pages/TestTake";
import Reels from "@/pages/Reels";
import CreatorHub from "@/pages/CreatorHub";
import Partner from "@/pages/Partner";
import Saas from "@/pages/Saas";
import MainsEvaluator from "@/pages/MainsEvaluator";
import AiExaminer from "@/pages/AiExaminer";
import Mentor from "@/pages/Mentor";
import Admin from "@/pages/Admin";
import StudyMaterial from "@/pages/StudyMaterial";
import Analytics from "@/pages/Analytics";
import CaArticle from "@/pages/CaArticle";
import { Desk, DeskPost } from "@/pages/Desk";
import { Courses } from "@/pages/Courses";
import MyCourses from "@/pages/MyCourses";
import Alerts from "@/pages/Alerts";
import Store from "@/pages/Store";
import Offers, { OfferRedirect } from "@/pages/Offers";
import Affiliate from "@/pages/Affiliate";
import AffiliateStorefront from "@/pages/AffiliateStorefront";
import Checkout from "@/pages/Checkout";
import Wallet from "@/pages/Wallet";
import BrandStorefront from "@/pages/BrandStorefront";
import PartnerApply from "@/pages/PartnerApply";
import PrintPublish from "@/pages/PrintPublish";
import PrintPartner from "@/pages/PrintPartner";
import PrintOrderTrack from "@/pages/PrintOrderTrack";
import HelpCenter from "@/pages/HelpCenter";
import { DemoHub } from "@/pages/Demo";
import { MyOrders, OrderTracking } from "@/pages/Orders";
import EcosystemHub from "@/pages/EcosystemHub";
import { API_BASE, apiPost, getAuthHeaders, wakeBackend } from "@/lib/api";
import { useMe } from "@/hooks/useMe";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
function PageActivityTracker() {
  const location = useLocation();
  const { data: me } = useMe();
  useEffect(() => {
    if (!me) return;
    const started = Date.now();
    const page = location.pathname.slice(0, 300);
    let sent = false;
    const finish = () => {
      if (sent) return;
      sent = true;
      const duration_seconds = Math.min(7200, Math.floor((Date.now() - started) / 1000));
      void apiPost("/track/event", { event_type: "page_visit", page, duration_seconds }).catch((error: unknown) => {
        console.warn("Could not save customer activity", error);
      });
    };
    void apiPost("/track/event", { event_type: "page_view", page }).catch((error: unknown) => {
      console.warn("Could not save customer activity", error);
    });
    window.addEventListener("pagehide", finish);
    return () => {
      window.removeEventListener("pagehide", finish);
      finish();
    };
  }, [location.key, location.pathname, me]);
  return null;
}

type JourneyPage = {
  path: string;
  title: string;
  entered_at: string;
  dwell_seconds: number;
  action_clicked: string;
};

let fallbackJourneySessionId = "";
function journeySessionId(): string {
  try {
    const stored = sessionStorage.getItem("kg_journey_session");
    if (stored) return stored;
    const created = crypto.randomUUID().replace(/-/g, "");
    sessionStorage.setItem("kg_journey_session", created);
    return created;
  } catch {
    fallbackJourneySessionId ||= crypto.randomUUID().replace(/-/g, "");
    return fallbackJourneySessionId;
  }
}

function VisitorJourneyTracker() {
  const location = useLocation();
  useEffect(() => {
    if (navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true) return;
    if (/^\/(admin|login|super-admin-login|reset-password|checkout|orders|wallet)(\/|$)/i.test(location.pathname)) return;

    const params = new URLSearchParams(location.search);
    const safeCampaign = (value: string | null) => (value || "").replace(/[^A-Za-z0-9._-]/g, "").slice(0, 120);
    let utmSource = "";
    let utmCampaign = "";
    try {
      utmSource = sessionStorage.getItem("kg_utm_source") || "";
      utmCampaign = sessionStorage.getItem("kg_utm_campaign") || "";
      if (params.has("utm_source")) {
        utmSource = safeCampaign(params.get("utm_source"));
        sessionStorage.setItem("kg_utm_source", utmSource);
      }
      if (params.has("utm_campaign")) {
        utmCampaign = safeCampaign(params.get("utm_campaign"));
        sessionStorage.setItem("kg_utm_campaign", utmCampaign);
      }
    } catch (error) {
      console.warn("Could not retain campaign attribution for this tab", error);
    }

    const path = location.pathname.slice(0, 300) || "/";
    const now = Date.now();
    const current: { path: string; title: string; enteredAt: number; action: string } = {
      path,
      title: document.title.slice(0, 160),
      enteredAt: now,
      action: "",
    };
    const queue: JourneyPage[] = [];
    let lastAddedEntryAt = -1;
    const addCurrent = () => {
      if (lastAddedEntryAt === current.enteredAt) return;
      const dwell = Math.min(7200, Math.max(0, Math.floor((Date.now() - current.enteredAt) / 1000)));
      queue.push({
        path: current.path,
        title: current.title,
        entered_at: new Date(current.enteredAt).toISOString(),
        dwell_seconds: dwell,
        action_clicked: current.action,
      });
      lastAddedEntryAt = current.enteredAt;
      if (queue.length > 200) queue.splice(0, queue.length - 200);
    };
    const flush = async () => {
      if (!queue.length) return;
      const page_timeline = queue.splice(0, 10);
      try {
        const headers = await getAuthHeaders();
        const response = await fetch(`${API_BASE}/analytics/journey-beacon`, {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            session_id: journeySessionId(),
            utm_source: utmSource,
            utm_campaign: utmCampaign,
            referrer_url: document.referrer,
            device_type: window.matchMedia("(max-width: 767px)").matches ? "Mobile" : window.matchMedia("(pointer: coarse)").matches ? "Tablet" : "Desktop",
            page_timeline,
          }),
          keepalive: true,
        });
        if (!response.ok) throw new Error(`Journey beacon returned ${response.status}`);
      } catch (error) {
        queue.unshift(...page_timeline);
        console.warn("Could not save visitor journey", error);
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        addCurrent();
        void flush();
      } else {
        current.enteredAt = Date.now();
        lastAddedEntryAt = -1;
      }
    };
    const onPageHide = () => {
      addCurrent();
      void flush();
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest("a,button") : null;
      if (!target) return;
      const anchor = target instanceof HTMLAnchorElement ? target : null;
      current.action = anchor ? `link:${new URL(anchor.href, window.location.href).pathname}` : "button";
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("click", onClick, true);
    return () => {
      addCurrent();
      void flush();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("click", onClick, true);
    };
  }, [location.key, location.pathname, location.search]);
  return null;
}

function ScrollToTop() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [pathname, search]);
  return null;
}

function PartnerRoute() {
  const [searchParams] = useSearchParams();
  const { data: me, isLoading } = useMe();
  const requestedTab = searchParams.get("tab");
  if (requestedTab === "pitch") return <AppShell><PartnerApply /></AppShell>;
  if (requestedTab === "login") {
    if (isLoading) return <PageLoader label="Checking your partner session" />;
    if (me?.role === "partner") return <AppShell><Partner /></AppShell>;
    if (me?.role === "admin" || me?.is_admin) return <Navigate to="/admin" replace />;
    return <Login />;
  }
  return <AppShell><RequirePartner><Partner /></RequirePartner></AppShell>;
}

function TenantStatusGate(){
  const location=useLocation();const preview=new URLSearchParams(location.search).get("tenant")||"";
  const resolved=useQuery({queryKey:["tenant-resolve",window.location.host,preview],queryFn:()=>apiGet<{status:string;message?:string;brand_name?:string;primary_color?:string;secondary_color?:string}>(`/tenant/resolve${preview?`?tenant=${encodeURIComponent(preview)}`:""}`),staleTime:60_000});
  useEffect(()=>{if(resolved.data?.status==="ready"&&resolved.data.brand_name){document.title=`${resolved.data.brand_name} · Learning Portal`;if(resolved.data.primary_color)document.documentElement.style.setProperty("--tenant-primary",resolved.data.primary_color);if(resolved.data.secondary_color)document.documentElement.style.setProperty("--tenant-secondary",resolved.data.secondary_color)}},[resolved.data]);
  if(!resolved.data||resolved.data.status==="ready"||resolved.data.status==="main_platform")return null;
  return <div className="fixed inset-0 z-[100000] grid place-items-center bg-slate-950 p-5 text-white"><div className="max-w-lg rounded-3xl border border-white/15 bg-white/10 p-8 text-center backdrop-blur-xl"><p className="text-xs font-black uppercase tracking-widest text-sky-200">{resolved.data.brand_name||"Academy Portal"}</p><h1 className="mt-3 font-heading text-2xl font-black">{resolved.data.message}</h1><p className="mt-3 text-sm text-white/70">Your academy portal will be available when its account and domain checks are complete.</p></div></div>;
}

function HomeRoute() {
  const [searchParams] = useSearchParams();
  if (searchParams.get("demo") === "youtuber") return <Navigate to="/teacher/exam-crackers-official?demo=youtuber" replace />;
  return <AppShell><CurrentAffairs /></AppShell>;
}

export default function App() {
  useEffect(() => {
    void wakeBackend();
    const pingBackend = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch(`${API_BASE}/health`, {
          credentials: "omit",
          cache: "no-store",
          mode: "cors",
        });
        if (!response.ok) throw new Error(`Health check returned ${response.status}`);
      } catch (error) {
        console.warn("Active-site backend keep-alive failed", error);
      }
    };
    const interval = window.setInterval(() => void pingBackend(), 4 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, []);

  return (
    <>
    <ScrollToTop />
    <PageActivityTracker />
    <VisitorJourneyTracker />
    <TenantStatusGate />
    <Routes>
      <Route path="/" element={<HomeRoute />} />
      <Route path="/login" element={<Login />} />
      <Route path="/super-admin-login" element={<Login />} />
      <Route
        path="/dashboard"
        element={<AppShell><RequireAuth redirectTo="/"><Dashboard /></RequireAuth></AppShell>}
      />
      <Route path="/current-affairs" element={<AppShell><CurrentAffairs /></AppShell>} />
      <Route path="/current-affairs/:caId" element={<AppShell><CaArticle /></AppShell>} />
      <Route path="/desk/:slug" element={<AppShell><Desk /></AppShell>} />
      <Route path="/desk/:slug/:postId" element={<AppShell><DeskPost /></AppShell>} />
      <Route path="/courses" element={<AppShell><Courses /></AppShell>} />
      <Route path="/pyq-practice" element={<AppShell><PyqPractice /></AppShell>} />
      <Route path="/test-series" element={<AppShell><TestSeries /></AppShell>} />
      <Route path="/tests" element={<AppShell><TestSeries /></AppShell>} />
      <Route path="/test-series/:testId" element={<TestTake />} />
      <Route path="/reels" element={<Reels />} />
      <Route path="/wallet" element={<AppShell><RequireAuth><Wallet /></RequireAuth></AppShell>} />
      <Route path="/offers" element={<AppShell><Offers /></AppShell>} />
      <Route path="/offers/brand/:brandSlug" element={<AppShell><BrandStorefront /></AppShell>} />
      <Route path="/partner/apply" element={<AppShell><PartnerApply /></AppShell>} />
      <Route path="/teacher/:slug" element={<CreatorHub />} />
      <Route path="/partner" element={<PartnerRoute />} />
      <Route path="/print-publish" element={<AppShell><PrintPublish /></AppShell>} />
      <Route path="/print-publish/partner" element={<AppShell><PrintPartner /></AppShell>} />
      <Route path="/print-publish/track" element={<AppShell><PrintOrderTrack /></AppShell>} />
      <Route path="/ecosystem/booksdom" element={<AppShell><EcosystemHub brand="booksdom" /></AppShell>} />
      <Route path="/ecosystem/kapamart" element={<AppShell><EcosystemHub brand="kapamart" /></AppShell>} />
      <Route path="/demo" element={<AppShell><DemoHub /></AppShell>} />
      <Route path="/saas" element={<AppShell><Saas /></AppShell>} />
      <Route path="/mains-evaluator" element={<AppShell><MainsEvaluator /></AppShell>} />
      <Route path="/ai-examiner" element={<AppShell><AiExaminer /></AppShell>} />
      <Route path="/ai-mentor" element={<AppShell><Mentor /></AppShell>} />
      <Route path="/study-material" element={<AppShell><StudyMaterial /></AppShell>} />
      <Route path="/analytics" element={<AppShell><RequireAuth redirectTo="/"><Analytics /></RequireAuth></AppShell>} />
      <Route path="/my-courses" element={<AppShell><RequireAuth><MyCourses /></RequireAuth></AppShell>} />
      <Route path="/alerts" element={<AppShell><RequireAuth redirectTo="/"><Alerts /></RequireAuth></AppShell>} />
      <Route path="/store" element={<AppShell><Store /></AppShell>} />
      <Route path="/offers/go/:offerId" element={<OfferRedirect />} />
      <Route path="/affiliate" element={<AppShell><Affiliate /></AppShell>} />
      <Route path="/c/:affiliateCode" element={<AffiliateStorefront />} />
      <Route path="/checkout" element={<AppShell><RequireAuth><Checkout /></RequireAuth></AppShell>} />
      <Route path="/orders" element={<AppShell><RequireAuth><MyOrders /></RequireAuth></AppShell>} />
      <Route path="/orders/:orderId" element={<AppShell><RequireAuth><OrderTracking /></RequireAuth></AppShell>} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/help" element={<AppShell><HelpCenter /></AppShell>} />
      <Route path="/admin" element={<AppShell><RequireAdmin><Admin /></RequireAdmin></AppShell>} />
      <Route path="*" element={<AppShell><div /></AppShell>} />
    </Routes>
    </>
  );
}
