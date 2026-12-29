import { Routes, Route, useLocation } from "react-router-dom";
import { useEffect } from "react";
import AppShell from "@/components/AppShell";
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
import Partner from "@/pages/Partner";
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
import Checkout from "@/pages/Checkout";
import { MyOrders, OrderTracking } from "@/pages/Orders";
import { apiPost } from "@/lib/api";
import { useMe } from "@/hooks/useMe";

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
function PageActivityTracker() {
  const location = useLocation();
  const { data: me } = useMe();
  useEffect(() => {
    if (!me) return;
    const started = Date.now();
    const page = `${location.pathname}${location.search}`.slice(0, 300);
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
  }, [location.key, location.pathname, location.search, me]);
  return null;
}

export default function App() {
  return (
    <>
    <PageActivityTracker />
    <Routes>
      <Route path="/" element={<AppShell><CurrentAffairs /></AppShell>} />
      <Route path="/login" element={<Login />} />
      <Route
        path="/dashboard"
        element={
          <AppShell>
            <RequireAuth redirectTo="/">
              <Dashboard />
            </RequireAuth>
          </AppShell>
        }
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
      <Route path="/partner" element={<AppShell><RequirePartner><Partner /></RequirePartner></AppShell>} />
      <Route path="/mains-evaluator" element={<AppShell><MainsEvaluator /></AppShell>} />
      <Route path="/ai-examiner" element={<AppShell><AiExaminer /></AppShell>} />
      <Route path="/ai-mentor" element={<AppShell><Mentor /></AppShell>} />
      <Route path="/study-material" element={<AppShell><StudyMaterial /></AppShell>} />
      <Route path="/analytics" element={<AppShell><RequireAuth redirectTo="/"><Analytics /></RequireAuth></AppShell>} />
      <Route path="/my-courses" element={<AppShell><RequireAuth><MyCourses /></RequireAuth></AppShell>} />
      <Route path="/alerts" element={<AppShell><RequireAuth redirectTo="/"><Alerts /></RequireAuth></AppShell>} />
      <Route path="/store" element={<AppShell><Store /></AppShell>} />
      <Route path="/checkout" element={<AppShell><RequireAuth><Checkout /></RequireAuth></AppShell>} />
      <Route path="/orders" element={<AppShell><RequireAuth><MyOrders /></RequireAuth></AppShell>} />
      <Route path="/orders/:orderId" element={<AppShell><RequireAuth><OrderTracking /></RequireAuth></AppShell>} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/admin" element={<AppShell><RequireAdmin><Admin /></RequireAdmin></AppShell>} />
      <Route path="*" element={<AppShell><div /></AppShell>} />
    </Routes>
    </>
  );
}
