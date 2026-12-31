import { Navigate, Routes, Route, useLocation, useSearchParams } from "react-router-dom";
import { lazy, Suspense, useEffect } from "react";
import AppShell, { PageLoader } from "@/components/AppShell";
import RequireAuth, { RequireAdmin, RequirePartner } from "@/components/RequireAuth";
import CurrentAffairs from "@/pages/CurrentAffairs";
import { apiGet } from "@/lib/api";
import { useQuery } from "@tanstack/react-query";
import { useMe } from "@/hooks/useMe";

const ResetPassword = lazy(() => import("@/pages/ResetPassword"));
const Login = lazy(() => import("@/pages/Login"));
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const PyqPractice = lazy(() => import("@/pages/PyqPractice"));
const TestSeries = lazy(() => import("@/pages/TestSeries"));
const TestTake = lazy(() => import("@/pages/TestTake"));
const Reels = lazy(() => import("@/pages/Reels"));
const CreatorHub = lazy(() => import("@/pages/CreatorHub"));
const Partner = lazy(() => import("@/pages/Partner"));
const Saas = lazy(() => import("@/pages/Saas"));
const MainsEvaluator = lazy(() => import("@/pages/MainsEvaluator"));
const AiExaminer = lazy(() => import("@/pages/AiExaminer"));
const Mentor = lazy(() => import("@/pages/Mentor"));
const Admin = lazy(() => import("@/pages/Admin"));
const StudyMaterial = lazy(() => import("@/pages/StudyMaterial"));
const Analytics = lazy(() => import("@/pages/Analytics"));
const CaArticle = lazy(() => import("@/pages/CaArticle"));
const Desk = lazy(() => import("@/pages/Desk").then((module) => ({ default: module.Desk })));
const DeskPost = lazy(() => import("@/pages/Desk").then((module) => ({ default: module.DeskPost })));
const Courses = lazy(() => import("@/pages/Courses").then((module) => ({ default: module.Courses })));
const MyCourses = lazy(() => import("@/pages/MyCourses"));
const Alerts = lazy(() => import("@/pages/Alerts"));
const Store = lazy(() => import("@/pages/Store"));
const Offers = lazy(() => import("@/pages/Offers"));
const OfferRedirect = lazy(() => import("@/pages/Offers").then((module) => ({ default: module.OfferRedirect })));
const Affiliate = lazy(() => import("@/pages/Affiliate"));
const AffiliateStorefront = lazy(() => import("@/pages/AffiliateStorefront"));
const Checkout = lazy(() => import("@/pages/Checkout"));
const Wallet = lazy(() => import("@/pages/Wallet"));
const BrandStorefront = lazy(() => import("@/pages/BrandStorefront"));
const PartnerApply = lazy(() => import("@/pages/PartnerApply"));
const PrintPublish = lazy(() => import("@/pages/PrintPublish"));
const PrintPartner = lazy(() => import("@/pages/PrintPartner"));
const PrintOrderTrack = lazy(() => import("@/pages/PrintOrderTrack"));
const HelpCenter = lazy(() => import("@/pages/HelpCenter"));
const DemoHub = lazy(() => import("@/pages/Demo").then((module) => ({ default: module.DemoHub })));
const MyOrders = lazy(() => import("@/pages/Orders").then((module) => ({ default: module.MyOrders })));
const OrderTracking = lazy(() => import("@/pages/Orders").then((module) => ({ default: module.OrderTracking })));
const EcosystemHub = lazy(() => import("@/pages/EcosystemHub"));

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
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
  return (
    <>
    <ScrollToTop />
    <TenantStatusGate />
    <Suspense fallback={<PageLoader label="Loading page" />}>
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
    </Suspense>
    </>
  );
}
