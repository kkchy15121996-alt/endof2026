import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Flame, Target } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { apiGet, ApiError, apiPost } from "@/lib/api";
import type { SiteSettings } from "@/lib/types";
import { motion } from "motion/react";
import { beginSession } from "@/lib/session";
import type { AuthResponse } from "@/lib/types";
import { Logo, SiteFooter } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    const body = err.body as { detail?: unknown } | null;
    if (typeof body?.detail === "string") return body.detail;
    if (Array.isArray(body?.detail) && body.detail.length > 0) {
      const first = body.detail[0] as { msg?: string };
      return first.msg ?? "Invalid input";
    }
  }
  return "Something went wrong — try again";
}

const DEFAULT_LOGIN_SLIDES = [
  { id: "live-current-affairs", media_type: "image" as const, media_url: "", badge: "LIVE CURRENT AFFAIRS", headline: "News that matters for exams.", subtitle: "Priority-filtered daily updates, explainers and linked questions.", highlight: "Updated continuously", active: true },
  { id: "real-time-alerts", media_type: "image" as const, media_url: "", badge: "REAL-TIME EXAM ALERTS", headline: "Never miss an important update.", subtitle: "Track jobs, admit cards, results and admissions in one desk.", highlight: "One tap follows", active: true },
  { id: "ai-mentor", media_type: "image" as const, media_url: "", badge: "AI MENTOR & MAINS", headline: "Mains evaluation in minutes.", subtitle: "Rubrics, examiner insights and an always-on AI mentor.", highlight: "7-point rubric", active: true },
  { id: "test-series", media_type: "image" as const, media_url: "", badge: "ALL-INDIA TEST SERIES", headline: "Practice under real exam pressure.", subtitle: "Timed mocks, instant analysis and performance trends.", highlight: "Live rankings", active: true },
];

function LoginShowcase() {
  const { data: site } = useQuery({ queryKey: ["site"], queryFn: () => apiGet<SiteSettings>("/site"), retry: false });
  const config = site?.login_slider;
  const slides = (config?.slides?.length ? config.slides : DEFAULT_LOGIN_SLIDES).filter((slide) => slide.active);
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex((i) => (slides.length ? i % slides.length : 0)), [slides.length]);
  useEffect(() => {
    if (!config?.autoplay || slides.length < 2) return;
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % slides.length), (config.interval_seconds || 5) * 1000);
    return () => window.clearInterval(timer);
  }, [config?.autoplay, config?.interval_seconds, slides.length]);
  const slide = slides[index] || slides[0];
  if (!slide) return null;
  const previous = () => setIndex((i) => (i - 1 + slides.length) % slides.length);
  const next = () => setIndex((i) => (i + 1) % slides.length);
  return (
    <div className="relative h-full min-h-[560px] overflow-hidden text-white" style={{ background: `linear-gradient(135deg, ${config?.gradient_from || "#0F172A"}, ${config?.gradient_to || "#0369A1"})` }}>
      {slide.media_url && slide.media_type === "video" ? (
        <video key={slide.media_url} src={slide.media_url} autoPlay muted loop playsInline className="absolute inset-0 h-full w-full object-cover" />
      ) : slide.media_url ? (
        <img key={slide.media_url} src={slide.media_url} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 opacity-80" style={{ background: `radial-gradient(circle at 20% 25%, ${config?.gradient_to || "#38BDF8"} 0, transparent 28%), radial-gradient(circle at 78% 68%, #A855F7 0, transparent 30%), linear-gradient(145deg, transparent, ${config?.overlay_color || "#0F172A"} 78%)` }} />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/25 to-transparent" />
      <motion.div key={slide.id} initial={{ opacity: 0, x: 35, scale: 0.97 }} animate={{ opacity: 1, x: 0, scale: 1 }} transition={{ duration: 0.55 }} className="absolute inset-x-0 bottom-0 p-8 sm:p-12">
        <div className="mb-5 w-fit rounded-full border border-white/30 bg-white/15 px-3 py-1 text-[11px] font-black tracking-[0.16em] backdrop-blur-xl shadow-[0_12px_35px_-15px_rgba(255,255,255,.8)]">{slide.badge}</div>
        <h2 className="max-w-xl font-heading text-4xl font-bold leading-tight sm:text-5xl">{slide.headline}</h2>
        <p className="mt-4 max-w-xl text-base text-sky-50 sm:text-lg">{slide.subtitle}</p>
        {slide.highlight && <span className="mt-5 inline-block rounded-2xl border border-white/20 bg-white/10 px-4 py-2 text-sm font-bold backdrop-blur-xl">{slide.highlight}</span>}
      </motion.div>
      <button type="button" onClick={previous} aria-label="Previous slide" className="absolute left-4 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-white/15 backdrop-blur-xl"><ChevronLeft /></button>
      <button type="button" onClick={next} aria-label="Next slide" className="absolute right-4 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-white/15 backdrop-blur-xl"><ChevronRight /></button>
      <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 gap-2">
        {slides.map((item, i) => <button key={item.id} onClick={() => setIndex(i)} aria-label={`Slide ${i + 1}`} className={`h-1.5 rounded-full transition-all ${i === index ? "w-8 bg-white" : "w-2 bg-white/50"}`} />)}
      </div>
    </div>
  );
}

export default function Login() {
  const navigate = useNavigate();
  const { data: site } = useQuery({ queryKey: ["site"], queryFn: () => apiGet<SiteSettings>("/site"), retry: false });
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [signupName, setSignupName] = useState("");
  const [signupEmail, setSignupEmail] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [otpChannel, setOtpChannel] = useState<"email" | "sms" | "whatsapp">("email");
  const [otpTarget, setOtpTarget] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [testingOtp, setTestingOtp] = useState("");
  const sendOtp = useMutation({
    mutationFn: () => apiPost<{ ok: boolean; mode: string; testing_otp?: string }>("/auth/send-otp", { channel: otpChannel, target: otpTarget }),
    onSuccess: (data) => {
      setOtpSent(true);
      setTestingOtp(data.testing_otp || "");
      toast.success(data.testing_otp ? `Testing OTP: ${data.testing_otp}` : "OTP sent");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const verifyOtp = useMutation({
    mutationFn: () => apiPost<AuthResponse>("/auth/verify-otp", { channel: otpChannel, target: otpTarget, otp: otpCode }),
    onSuccess: (session) => {
      beginSession(session);
      toast.success("Signed in successfully");
      navigate(session.user.role === "admin" || session.user.is_admin ? "/admin" : "/dashboard");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const google = useMutation({
    mutationFn: () => apiPost<AuthResponse>("/auth/google", {}),
    onSuccess: (session) => {
      beginSession(session);
      toast.success("Signed in with Google");
      navigate(session.user.role === "admin" || session.user.is_admin ? "/admin" : "/dashboard");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  const demo = useMutation({
    mutationFn: () => apiPost<AuthResponse>("/auth/demo"),
    onSuccess: (session) => {
      beginSession(session);
      toast.success(`Welcome back, ${session.user.name}!`);
      navigate(session.user.role === "admin" || session.user.is_admin ? "/admin" : "/dashboard");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const login = useMutation({
    mutationFn: (body: { email: string; password: string }) => apiPost<AuthResponse>("/auth/login", body),
    onSuccess: (session) => {
      beginSession(session);
      toast.success(`Welcome back, ${session.user.name}!`);
      navigate(session.user.role === "admin" || session.user.is_admin ? "/admin" : "/dashboard");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const signup = useMutation({
    mutationFn: (body: { name: string; email: string; password: string }) =>
      apiPost<AuthResponse>("/auth/register", body),
    onSuccess: (session) => {
      beginSession(session);
      toast.success(`Welcome to KalamRobot, ${session.user.name}! Day 1 of 365 starts now.`);
      navigate(session.user.role === "admin" || session.user.is_admin ? "/admin" : "/dashboard");
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  return (
    <>
    <div className="grid min-h-svh grid-cols-1 lg:grid-cols-2">
      <div className="hidden lg:block"><LoginShowcase /></div>
      <div className="block lg:hidden"><div className="h-[420px]"><LoginShowcase /></div></div>

      {/* Form panel */}
      <div className="flex flex-col items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-md">
          <div className="lg:hidden">
            <Logo />
          </div>
          <h1 className="mt-8 font-heading text-3xl tracking-tight text-slate-900">{site?.login_slider?.welcome_title || "Begin your ascent."}</h1>
          <p className="mt-1 text-sm text-slate-500">{site?.login_slider?.welcome_subtitle || "Streaks, targets and pattern intelligence — saved to your account."}</p>

          <Tabs defaultValue="login" className="mt-8">
            <TabsList className="grid w-full grid-cols-2" data-testid="auth-tabs">
              <TabsTrigger value="login" data-testid="auth-tab-login">Login</TabsTrigger>
              <TabsTrigger value="signup" data-testid="auth-tab-signup">Sign Up</TabsTrigger>
            </TabsList>

            <TabsContent value="login" className="mt-6 space-y-4">
              <Button data-testid="google-login" type="button" variant="outline" className="w-full rounded-2xl" onClick={() => google.mutate()} disabled={google.isPending}>
                Continue with Google (Gmail)
              </Button>
              <div className="grid grid-cols-3 gap-2">
                {(["email", "sms", "whatsapp"] as const).map((channel) => (
                  <Button key={channel} type="button" variant={otpChannel === channel ? "default" : "outline"} size="sm" onClick={() => { setOtpChannel(channel); setOtpSent(false); }}>
                    {channel === "sms" ? "SMS OTP" : channel === "whatsapp" ? "WhatsApp OTP" : "Email OTP"}
                  </Button>
                ))}
              </div>
              <div className="space-y-2 rounded-2xl border border-sky-100 bg-sky-50/50 p-4">
                <Label>{otpChannel === "email" ? "Email address" : "Mobile number (+91)"}</Label>
                <Input value={otpTarget} onChange={(e) => setOtpTarget(e.target.value)} placeholder={otpChannel === "email" ? "name@example.com" : "+91XXXXXXXXXX"} />
                <Button type="button" className="w-full" variant="outline" onClick={() => sendOtp.mutate()} disabled={!otpTarget || sendOtp.isPending}>
                  {sendOtp.isPending ? "Sending…" : otpChannel === "email" ? "Send Email OTP" : otpChannel === "sms" ? "Send SMS OTP" : "Send OTP on WhatsApp"}
                </Button>
                {otpSent && <div className="grid grid-cols-[1fr_auto] gap-2"><Input value={otpCode} onChange={(e) => setOtpCode(e.target.value)} maxLength={6} placeholder="6-digit OTP" /><Button type="button" onClick={() => verifyOtp.mutate()} disabled={otpCode.length !== 6}>Verify</Button></div>}
                {testingOtp && <p className="rounded-lg bg-amber-100 px-3 py-2 text-xs font-bold text-amber-900">Testing mode preview OTP: {testingOtp}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="login-email">Email</Label>
                <Input
                  id="login-email"
                  data-testid="login-email-input"
                  type="email"
                  placeholder="aspirant@example.com"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="login-password">Password</Label>
                <Input
                  id="login-password"
                  data-testid="login-password-input"
                  type="password"
                  placeholder="••••••••"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                />
              </div>
              <Link to="/reset-password" data-testid="forgot-password-link" className="block text-right text-xs font-medium text-sky-600 hover:underline">
                Forgot password?
              </Link>
              <Button
                data-testid="login-submit-button"
                className="w-full rounded-full bg-sky-600 hover:bg-sky-700"
                size="lg"
                disabled={login.isPending}
                onClick={() => login.mutate({ email: loginEmail, password: loginPassword })}
              >
                {login.isPending ? "Signing in…" : "Login"}
              </Button>
              <Button
                data-testid="login-demo-fill-button"
                variant="outline"
                className="w-full rounded-full border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                disabled={demo.isPending}
                onClick={() => demo.mutate()}
              >
                {demo.isPending ? "Signing in…" : "Continue with demo account"}
              </Button>
            </TabsContent>

            <TabsContent value="signup" className="mt-6 space-y-4">
              <Button type="button" variant="outline" className="w-full rounded-2xl" onClick={() => google.mutate()} disabled={google.isPending}>Continue with Google (Gmail)</Button>
              <div className="space-y-2">
                <Label htmlFor="signup-name">Your name</Label>
                <Input
                  id="signup-name"
                  data-testid="signup-name-input"
                  placeholder="Kalam's next aspirant"
                  value={signupName}
                  onChange={(e) => setSignupName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="signup-email">Email</Label>
                <Input
                  id="signup-email"
                  data-testid="signup-email-input"
                  type="email"
                  placeholder="aspirant@example.com"
                  value={signupEmail}
                  onChange={(e) => setSignupEmail(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="signup-password">Password (min 8 characters)</Label>
                <Input
                  id="signup-password"
                  data-testid="signup-password-input"
                  type="password"
                  placeholder="••••••••"
                  value={signupPassword}
                  onChange={(e) => setSignupPassword(e.target.value)}
                />
              </div>
              <Button
                data-testid="signup-submit-button"
                className="w-full rounded-full bg-emerald-600 hover:bg-emerald-700"
                size="lg"
                disabled={signup.isPending}
                onClick={() => signup.mutate({ name: signupName, email: signupEmail, password: signupPassword })}
              >
                {signup.isPending ? "Creating…" : "Create account"}
              </Button>
            </TabsContent>
          </Tabs>

          <p className="mt-6 text-center text-xs text-slate-400">
            By continuing you agree to keep the streak alive. <Link to="/" className="text-sky-600 hover:underline">Back to home</Link>
          </p>
        </div>
      </div>
    </div>
    <SiteFooter />
    </>
  );
}
