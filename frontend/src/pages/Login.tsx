import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, Loader2, LockKeyhole, Mail, MessageCircle, Smartphone, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { apiAuthPost, apiGet, ApiError, ApiTimeoutError, type AuthRequestState, wakeBackend } from "@/lib/api";
import { beginSession } from "@/lib/session";
import type { AuthResponse } from "@/lib/types";
import { DEFAULT_AUTH_STAGE, type AuthStageSettings } from "@/lib/authStage";
import type { AuthIntegrationsSettings } from "@/lib/authIntegrations";
import { isUiControlEnabled, uiControlLabel, type UiControls } from "@/lib/siteControls";

type GoogleCredentialResponse = { credential?: string };
type GoogleIdentityApi = {
  initialize: (options: { client_id: string; callback: (response: GoogleCredentialResponse) => void }) => void;
  renderButton: (parent: HTMLElement, options: { theme: "outline"; size: "large"; text: "continue_with"; shape: "rectangular"; width: number }) => void;
};

declare global {
  interface Window {
    google?: { accounts?: { id?: GoogleIdentityApi } };
  }
}

type PublicSettings = {
  brand_name?: string;
  logo_url?: string;
  auth_stage?: Partial<AuthStageSettings>;
  auth_integrations?: Pick<AuthIntegrationsSettings, "google_client_id" | "google_login_enabled">;
  ui_controls?: UiControls;
};
type Mode = "login" | "signup";
type Method = "phone" | "email" | "password";
type PortalIntent = "student" | "partner" | "print_partner" | "admin";
type OtpChannel = "sms" | "whatsapp" | "email";
const SUPER_ADMIN_EMAIL = "kkchy15121996@gmail.com";

function errorMessage(error: unknown): string {
  if (error instanceof ApiTimeoutError || error instanceof TypeError || (error instanceof Error && error.message === "Failed to fetch")) {
    return "The server is still waking up. Please try again in a moment.";
  }
  if (error instanceof ApiError) {
    const body = error.body as { detail?: unknown; error_type?: unknown } | null;
    if (typeof body?.detail === "string") {
      return typeof body.error_type === "string"
        ? `${body.detail} (${body.error_type})`
        : body.detail;
    }
    if (Array.isArray(body?.detail) && body.detail.length) return String((body.detail[0] as { msg?: string }).msg || "Invalid input");
  }
  return error instanceof Error ? error.message : "Something went wrong — please try again";
}

export default function Login() {
  const navigate = useNavigate();
  const { data: settings } = useQuery({ queryKey: ["public-auth-settings"], queryFn: () => apiGet<PublicSettings>(`/site-settings?t=${Date.now()}`), retry: false });
  const stage: AuthStageSettings = {
    ...DEFAULT_AUTH_STAGE,
    ...(settings?.auth_stage || {}),
    side_highlights: settings?.auth_stage?.side_highlights?.length === 4
      ? settings.auth_stage.side_highlights
      : DEFAULT_AUTH_STAGE.side_highlights,
  };
  const [mode, setMode] = useState<Mode>("login");
  const isPrivateAdminGate = window.location.pathname === "/super-admin-login";
  const [portalIntent,setPortalIntent]=useState<PortalIntent>(()=>{const params=new URLSearchParams(window.location.search);const intent=params.get("role");return window.location.pathname==="/super-admin-login"||intent==="admin"?"admin":intent==="print_partner"?"print_partner":intent==="partner"||window.location.pathname==="/partner"&&params.get("tab")==="login"?"partner":"student"});
  const [method, setMethod] = useState<Method>(() => isPrivateAdminGate ? "email" : "phone");
  const [methodTouched, setMethodTouched] = useState(false);
  const [otpChannel, setOtpChannel] = useState<OtpChannel>(() => isPrivateAdminGate ? "email" : "whatsapp");
  const [target, setTarget] = useState(() => isPrivateAdminGate ? SUPER_ADMIN_EMAIL : "");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(() => isPrivateAdminGate ? SUPER_ADMIN_EMAIL : "");
  const [password, setPassword] = useState("");
  const [studentReferralCode] = useState(() => new URLSearchParams(window.location.search).get("ref_student")?.trim().toUpperCase() ?? "");
  const [adminRecoveryOpen, setAdminRecoveryOpen] = useState(false);
  const [adminRecoveryPin, setAdminRecoveryPin] = useState("");
  const [adminNewPassword, setAdminNewPassword] = useState("");
  const [adminNewPasswordConfirm, setAdminNewPasswordConfirm] = useState("");
  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [testingOtp, setTestingOtp] = useState("");
  const [modeTouched, setModeTouched] = useState(false);
  const otpInput = useRef<HTMLInputElement | null>(null);
  const googleButtonRef = useRef<HTMLDivElement | null>(null);
  const [googleError, setGoogleError] = useState("");
  const [authConnectionState, setAuthConnectionState] = useState<AuthRequestState>(null);
  const isSuperAdminEmail = email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
  const showAdminRecovery = adminRecoveryOpen && mode === "login" && method === "password" && isSuperAdminEmail;
  const settingsGoogleClientId = settings?.auth_integrations?.google_client_id?.trim() || "";
  const environmentGoogleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() || "";
  const googleClientId = settingsGoogleClientId || environmentGoogleClientId;
  const googleEnabled = Boolean(
    googleClientId &&
    (settings?.auth_integrations ? settings.auth_integrations.google_login_enabled : true),
  );
  useEffect(() => { if (!isPrivateAdminGate && settings?.auth_stage?.default_tab && !modeTouched) setMode(settings.auth_stage.default_tab); }, [settings?.auth_stage?.default_tab, modeTouched, isPrivateAdminGate]);
  useEffect(() => {
    if (isPrivateAdminGate) {
      setMethod("email");
      setOtpChannel("email");
      return;
    }
    const defaultMethod = settings?.auth_stage?.default_auth_tab;
    if (defaultMethod && !methodTouched) {
      setMethod(defaultMethod);
      if (defaultMethod === "email") setOtpChannel("email");
      else if (defaultMethod === "phone") setOtpChannel("whatsapp");
    }
  }, [settings?.auth_stage?.default_auth_tab, methodTouched, isPrivateAdminGate]);
  useEffect(() => { if (resendSeconds <= 0) return; const timer = window.setInterval(() => setResendSeconds(value => Math.max(0, value - 1)), 1000); return () => window.clearInterval(timer); }, [resendSeconds]);
  useEffect(() => { void wakeBackend(); }, []);

  const finish = (session: AuthResponse, message: string) => {
    const isAdmin = session.user.role === "admin" || session.user.is_admin;
    const isPartner = session.user.role === "partner";
    if (portalIntent === "admin" && (!isAdmin || session.user.email.trim().toLowerCase() !== SUPER_ADMIN_EMAIL)) {
      toast.error("This private sign-in is reserved for the Super Admin account.");
      return;
    }
    beginSession(session);
    if(portalIntent==="partner"&&!isPartner&&!isAdmin)toast.message("This account has not been activated for the Partner Portal yet.");
    toast.success(isAdmin ? "Super Admin access confirmed" : message);
    navigate(isAdmin ? "/admin" : portalIntent === "print_partner" ? "/print-publish/partner" : isPartner ? "/partner" : "/dashboard");
  };
  const otpAddress = method === "phone" ? (() => { const digits = target.replace(/\D/g, ""); return digits.startsWith("91") ? `+${digits}` : `+91${digits}`; })() : target.trim();
  const authPost = <T,>(path: string, body: unknown) => apiAuthPost<T>(path, body, setAuthConnectionState);
  const sendOtp = useMutation({ mutationFn: () => authPost<{ ok: boolean; mode: string; dev_otp?: string; testing_otp?: string }>("/auth/send-otp", { channel: otpChannel, target: otpAddress }), onSuccess: data => { const otpPreview = data.dev_otp || data.testing_otp || ""; setOtpSent(true); setTestingOtp(otpPreview); setOtp(""); setResendSeconds(45); toast.success(otpPreview ? `Testing OTP: ${otpPreview}` : "OTP sent"); window.setTimeout(() => otpInput.current?.focus(), 80); }, onError: error => toast.error(errorMessage(error)) });
  const verifyOtp = useMutation({ mutationFn: (input: { code: string }) => authPost<AuthResponse>("/auth/verify-otp", { channel: otpChannel, target: otpAddress, otp: input.code, name: mode === "signup" ? name.trim() : "", student_referral_code: mode === "signup" ? studentReferralCode : "" }), onSuccess: session => finish(session, mode === "signup" ? "Account verified and ready" : "Signed in successfully"), onError: error => toast.error(errorMessage(error)) });
  const google = useMutation({ mutationFn: (credential: string) => authPost<AuthResponse>("/auth/google", { credential }), onSuccess: session => finish(session, "Signed in with Google"), onError: error => toast.error(errorMessage(error)) });
  const login = useMutation({ mutationFn: () => authPost<AuthResponse>("/auth/login", { email: email.trim().toLowerCase(), password }), onSuccess: session => finish(session, `Welcome back, ${session.user.name}!`), onError: error => toast.error(errorMessage(error)) });
  const signup = useMutation({ mutationFn: () => authPost<AuthResponse>("/auth/register", { name: name.trim(), email: email.trim(), password, student_referral_code: studentReferralCode }), onSuccess: session => finish(session, `Welcome to KapaGlobal, ${session.user.name}!`), onError: error => toast.error(errorMessage(error)) });
  const demo = useMutation({ mutationFn: () => authPost<AuthResponse>("/auth/demo-login", {}), onSuccess: session => finish(session, "Demo student session ready"), onError: error => toast.error(errorMessage(error)) });
  const adminQuickReset = useMutation({
    mutationFn: () => authPost<AuthResponse>("/auth/admin-quick-reset", {
      email: SUPER_ADMIN_EMAIL,
      new_password: adminNewPassword,
      recovery_pin: adminRecoveryPin,
    }),
    onSuccess: session => {
      setAdminRecoveryPin("");
      setAdminNewPassword("");
      setAdminNewPasswordConfirm("");
      setAdminRecoveryOpen(false);
      finish(session, "Super Admin password updated");
    },
    onError: error => toast.error(errorMessage(error)),
  });

  useEffect(() => {
    const clientId = googleClientId;
    const container = googleButtonRef.current;
    if (!googleEnabled || !clientId || !container) return;
    let active = true;
    setGoogleError("");
    const renderGoogleButton = () => {
      const googleId = window.google?.accounts?.id;
      if (!active || !googleId) {
        if (active) setGoogleError("Google sign-in could not be loaded. Please try again later.");
        return;
      }
      container.replaceChildren();
      googleId.initialize({
        client_id: clientId,
        callback: response => {
          if (!response.credential) {
            setGoogleError("Google did not return a sign-in credential.");
            return;
          }
          google.mutate(response.credential);
        },
      });
      googleId.renderButton(container, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
        width: Math.floor(container.getBoundingClientRect().width),
      });
    };
    if (window.google?.accounts?.id) {
      renderGoogleButton();
      return () => { active = false; container.replaceChildren(); };
    }
    let script = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    if (!script) {
      script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
    }
    const onLoad = () => renderGoogleButton();
    const onError = () => { if (active) setGoogleError("Google sign-in could not be loaded. Please try again later."); };
    script.addEventListener("load", onLoad);
    script.addEventListener("error", onError);
    if (!script.isConnected) document.head.appendChild(script);
    return () => {
      active = false;
      script?.removeEventListener("load", onLoad);
      script?.removeEventListener("error", onError);
      container.replaceChildren();
    };
  }, [googleEnabled, googleClientId, google.mutate]);

  const setAuthMode = (next: Mode) => { setModeTouched(true); setMode(next); setOtpSent(false); setOtp(""); };
  const setAuthMethod = (next: Method) => { setMethodTouched(true); setMethod(next); setOtpSent(false); setOtp(""); if (next === "email") setOtpChannel("email"); else if (next === "phone" && otpChannel === "email") setOtpChannel("whatsapp"); };
  const background = stage.style === "custom_image" && stage.background_image_url
    ? { backgroundImage: `linear-gradient(135deg,rgba(15,23,42,.45),rgba(15,23,42,.25)),url("${stage.background_image_url}")`, backgroundSize: "cover", backgroundPosition: "center" }
    : { background: stage.style === "exam_stats" ? "radial-gradient(ellipse at 16% 18%,rgba(14,165,233,.24),transparent 36%),radial-gradient(ellipse at 82% 82%,rgba(99,102,241,.22),transparent 38%),linear-gradient(140deg,#f8fafc,#eff6ff 55%,#f1f5f9)" : "radial-gradient(ellipse at 12% 15%,rgba(56,189,248,.18),transparent 34%),radial-gradient(ellipse at 88% 82%,rgba(99,102,241,.15),transparent 36%),linear-gradient(145deg,#f8fafc,#eef2ff 58%,#f8fafc)" };
  const inputClass = "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-sky-500 focus:ring-4 focus:ring-sky-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:ring-sky-900/40";
  const labelClass = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400";
  const sendTargetOtp = () => { if (!target.trim()) return toast.error(method === "email" ? "Enter your email address" : "Enter your mobile number"); if (method === "phone" && target.replace(/\D/g, "").length < 10) return toast.error("Enter a valid 10-digit mobile number"); if (mode === "signup" && !name.trim()) return toast.error("Enter your name to create your account"); sendOtp.mutate(); };
  const submitAdminRecovery = () => {
    if (adminNewPassword.length < 8) return toast.error("New password must be at least 8 characters");
    if (adminNewPassword !== adminNewPasswordConfirm) return toast.error("New passwords do not match");
    if (!adminRecoveryPin.trim()) return toast.error("Enter the Super Admin recovery PIN");
    adminQuickReset.mutate();
  };
  const leftIcons = [Check, LockKeyhole] as const;
  const rightIcons = [MessageCircle, Smartphone] as const;
  const brandName = settings?.brand_name || "KapaGlobal";
  const loginTitle = (stage.login_title || DEFAULT_AUTH_STAGE.login_title).replace("{brand_name}", brandName);
  return <div className={`relative flex ${showAdminRecovery ? "min-h-[100dvh] items-start overflow-y-auto py-4" : "h-[100dvh] min-h-[100dvh] items-center overflow-hidden"} justify-center p-4 text-slate-900 dark:text-white`} style={background}>
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true"><div className="absolute left-[calc(50%-34rem)] top-1/2 size-[30rem] -translate-y-1/2 rounded-full bg-sky-300/20 blur-3xl dark:bg-sky-500/10"/><div className="absolute right-[calc(50%-34rem)] top-1/2 size-[30rem] -translate-y-1/2 rounded-full bg-indigo-300/20 blur-3xl dark:bg-indigo-500/10"/></div>
    {stage.style === "exam_stats" && <div className="absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-white/70 bg-white/55 px-3 py-1.5 text-[10px] font-semibold text-slate-600 shadow-sm backdrop-blur-xl sm:top-6 sm:text-xs"><span className="size-1.5 animate-pulse rounded-full bg-emerald-500"/>Live exam prep · Daily tests · Progress insights</div>}
    <div className="relative z-10 mx-auto grid w-full max-w-6xl grid-cols-1 items-center gap-6 overflow-hidden px-0 lg:grid-cols-[minmax(0,1fr)_400px_minmax(0,1fr)] lg:px-8">
    {stage.show_side_motto_cards && <>
      <aside aria-label="Platform motto and purpose" className="hidden w-full max-w-72 justify-self-end flex-col gap-3 lg:col-start-1 lg:row-start-1 lg:flex">
        <div className="rounded-[1.65rem] border border-white/60 bg-white/40 p-5 shadow-[0_24px_80px_-48px_rgba(15,23,42,.55)] backdrop-blur-2xl dark:border-white/10 dark:bg-slate-900/40">
          <span className="inline-flex rounded-full border border-sky-200/80 bg-sky-50/70 px-2.5 py-1 text-[9px] font-black tracking-[.13em] text-sky-800 dark:border-sky-300/15 dark:bg-sky-400/10 dark:text-sky-200">{stage.motto_badge}</span>
          <h2 className="mt-4 whitespace-pre-line font-heading text-[1.7rem] font-black leading-[1.08] tracking-tight text-slate-900 dark:text-white">{stage.motto_headline}</h2>
          <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{stage.motto_subtext}</p>
        </div>
        {stage.side_highlights.slice(0, 2).map((item, index) => {
          const Icon = leftIcons[index];
          return <div key={`left-${item.title}`} className="flex items-start gap-3 rounded-2xl border border-white/60 bg-white/45 p-3.5 shadow-sm backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/45">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-sky-100/80 text-sky-700 dark:bg-sky-400/10 dark:text-sky-200"><Icon className="size-4"/></span>
            <span><span className="block text-xs font-bold leading-snug text-slate-800 dark:text-slate-100">{item.title}</span><span className="mt-1 block text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">{item.subtitle}</span></span>
          </div>;
        })}
      </aside>
      <aside aria-label="Live trust and learning ecosystem" className="hidden w-full max-w-72 justify-self-start flex-col gap-3 lg:col-start-3 lg:row-start-1 lg:flex">
        <div className="rounded-[1.65rem] border border-white/60 bg-white/40 p-5 shadow-[0_24px_80px_-48px_rgba(15,23,42,.55)] backdrop-blur-2xl dark:border-white/10 dark:bg-slate-900/40">
          <span className="text-[9px] font-black tracking-[.16em] text-indigo-700 dark:text-indigo-300">BUILT FOR THE LONG GAME</span>
          <h2 className="mt-3 font-heading text-xl font-black leading-tight tracking-tight text-slate-900 dark:text-white">A smarter rhythm for every exam day.</h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">Stay connected to your community and keep revision moving, one day at a time.</p>
        </div>
        {stage.side_highlights.slice(2, 4).map((item, index) => {
          const Icon = rightIcons[index];
          return <div key={`right-${item.title}`} className="flex items-start gap-3 rounded-2xl border border-white/60 bg-white/45 p-3.5 shadow-sm backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/45">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-indigo-100/80 text-indigo-700 dark:bg-indigo-400/10 dark:text-indigo-200"><Icon className="size-4"/></span>
            <span><span className="block text-xs font-bold leading-snug text-slate-800 dark:text-slate-100">{item.title}</span><span className="mt-1 block text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">{item.subtitle}</span></span>
          </div>;
        })}
      </aside>
    </>}
    <section className="w-full max-w-[400px] rounded-2xl border bg-white/95 p-5 shadow-2xl backdrop-blur-xl dark:bg-slate-900/95 sm:p-6 lg:col-start-2 lg:row-start-1" style={{ borderColor: stage.card_accent_color }} aria-label="KapaGlobal account access">
      <header className="mb-4 flex items-center gap-3"><div className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-sm font-black text-white shadow-lg shadow-indigo-200/70">{settings?.logo_url?<img src={settings.logo_url} alt="" className="h-full w-full object-contain p-1"/>:"KG"}</div><div className="min-w-0 flex-1"><h1 className="font-heading text-lg font-bold leading-tight tracking-tight text-slate-900 dark:text-white">{isPrivateAdminGate ? "Super Admin Private Login" : loginTitle}</h1><p className="mt-0.5 text-xs leading-tight text-slate-500 dark:text-slate-400">{isPrivateAdminGate ? "Private access · email OTP or password" : stage.login_subtitle}</p></div><Link to="/" aria-label="Home" className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800">Home <X className="size-3"/></Link></header>

      {!isPrivateAdminGate&&<div className="mb-3 grid h-9 grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800" role="tablist" aria-label="Account mode"><button type="button" role="tab" aria-selected={mode==="login"} data-testid="auth-tab-login" onClick={()=>setAuthMode("login")} className={`rounded-lg text-xs font-bold transition ${mode==="login"?"bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white":"text-slate-500"}`}>Login</button><button type="button" role="tab" aria-selected={mode==="signup"} data-testid="auth-tab-signup" onClick={()=>setAuthMode("signup")} className={`rounded-lg text-xs font-bold transition ${mode==="signup"?"bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white":"text-slate-500"}`}>Sign Up</button></div>}
      {mode==="login"&&!isPrivateAdminGate&&<div className="mb-3 grid grid-cols-3 gap-1 rounded-xl border border-indigo-100 bg-indigo-50/70 p-1" aria-label="Choose portal"><button type="button" onClick={()=>setPortalIntent("student")} className={`rounded-lg px-1 py-2 text-[10px] font-black ${portalIntent==="student"?"bg-white text-indigo-900 shadow":"text-slate-500"}`}>Student</button><button type="button" onClick={()=>setPortalIntent("partner")} className={`rounded-lg px-1 py-2 text-[10px] font-black ${portalIntent==="partner"?"bg-white text-indigo-900 shadow":"text-slate-500"}`}>Partner / Vendor</button><button type="button" onClick={()=>setPortalIntent("print_partner")} className={`rounded-lg px-1 py-2 text-[10px] font-black ${portalIntent==="print_partner"?"bg-white text-indigo-900 shadow":"text-slate-500"}`}>Print & Publish</button></div>}

      {!isPrivateAdminGate && googleClientId && isUiControlEnabled(settings?.ui_controls, "login_google_button") && <div className="space-y-2">
        <p className="text-center text-xs font-semibold text-slate-600">{uiControlLabel(settings?.ui_controls, "login_google_button")}</p>
        {googleEnabled
          ? <div ref={googleButtonRef} data-testid="google-login" className="flex min-h-10 w-full items-center justify-center overflow-hidden" aria-label={uiControlLabel(settings?.ui_controls, "login_google_button")}/>
          : <p className="text-center text-[11px] text-slate-500">Enable Google login in /admin → Auth Keys</p>}
        {google.isPending && <p className="text-center text-xs text-slate-500">Connecting to Google…</p>}
        {googleError && <p role="alert" className="text-center text-xs text-rose-600">{googleError}</p>}
      </div>}
      <div className="my-3 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[.13em] text-slate-400"><span className="h-px flex-1 bg-slate-200 dark:bg-slate-700"/>or continue with<span className="h-px flex-1 bg-slate-200 dark:bg-slate-700"/></div>
      {authConnectionState && <p role="status" aria-live="polite" className="mb-3 rounded-lg bg-sky-50 px-3 py-2 text-center text-xs font-medium text-sky-800">{authConnectionState === "retrying" ? "Waking up backend server, retrying your login..." : "Waking up backend server, logging you in..."}</p>}

      <div className={`mb-3 grid gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800 ${isPrivateAdminGate ? "grid-cols-2" : "grid-cols-3"}`} aria-label="Sign in method">{(isPrivateAdminGate ? ["email", "password"] as const : ["phone","email","password"] as const).map(item=><button type="button" key={item} onClick={()=>setAuthMethod(item)} className={`h-8 rounded-lg text-[11px] font-bold transition ${method===item?"bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white":"text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"}`}>{item==="phone"?"Phone OTP":item==="email"?"Email OTP":"Password"}</button>)}</div>

      {method==="phone"&&<div className="space-y-2.5">{mode==="signup"&&<label className="block"><span className={labelClass}>Your name</span><div className="relative"><UserRound className="absolute left-3 top-3 size-4 text-slate-400"/><input data-testid="signup-name-input" autoComplete="name" className={`${inputClass} pl-9`} value={name} onChange={event=>setName(event.target.value)} placeholder="Full name"/></div></label>}<label className="block"><span className={labelClass}>Mobile number</span><div className="flex gap-2"><span className="flex h-10 shrink-0 items-center rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">+91</span><input data-testid="phone-otp-target" className={inputClass} autoComplete="tel-national" inputMode="tel" value={target} onChange={event=>setTarget(event.target.value.replace(/[^0-9+\s-]/g,""))} placeholder="Mobile number"/></div></label><div className="flex items-center justify-between"><span className="text-[11px] font-medium text-slate-500">Send code via</span><div className="flex rounded-full bg-slate-100 p-0.5 dark:bg-slate-800"><button type="button" onClick={()=>{setOtpChannel("whatsapp");setOtpSent(false)}} className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${otpChannel==="whatsapp"?"bg-emerald-600 text-white":"text-slate-500"}`}>WhatsApp</button><button type="button" onClick={()=>{setOtpChannel("sms");setOtpSent(false)}} className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${otpChannel==="sms"?"bg-slate-800 text-white":"text-slate-500"}`}>SMS</button></div></div>{otpSent?<OtpEntry otp={otp} setOtp={setOtp} inputRef={otpInput} resendSeconds={resendSeconds} onResend={sendTargetOtp} onVerify={()=>verifyOtp.mutate({code:otp})} verifying={verifyOtp.isPending}/>:<button type="button" onClick={sendTargetOtp} disabled={sendOtp.isPending} className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-slate-950 text-sm font-bold text-white transition hover:bg-slate-800 disabled:opacity-60 dark:bg-white dark:text-slate-900">{otpChannel==="whatsapp"?<MessageCircle className="size-4"/>:<Smartphone className="size-4"/>}{sendOtp.isPending?"Sending OTP…":"Send OTP →"}</button>}</div>}

      {method==="email"&&<div className="space-y-2.5">{mode==="signup"&&<label className="block"><span className={labelClass}>Your name</span><input data-testid="signup-name-input" autoComplete="name" className={inputClass} value={name} onChange={event=>setName(event.target.value)} placeholder="Full name"/></label>}<label className="block"><span className={labelClass}>Email address</span><div className="relative"><Mail className="absolute left-3 top-3 size-4 text-slate-400"/><input data-testid="email-otp-target" className={`${inputClass} pl-9`} type="email" autoComplete="email" value={target} onChange={event=>setTarget(event.target.value)} placeholder="you@example.com"/></div></label>{otpSent?<OtpEntry otp={otp} setOtp={setOtp} inputRef={otpInput} resendSeconds={resendSeconds} onResend={sendTargetOtp} onVerify={()=>verifyOtp.mutate({code:otp})} verifying={verifyOtp.isPending}/>:<button type="button" onClick={sendTargetOtp} disabled={sendOtp.isPending} className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-slate-950 text-sm font-bold text-white disabled:opacity-60 dark:bg-white dark:text-slate-900"><Mail className="size-4"/>{sendOtp.isPending?"Sending…":"Send Email OTP →"}</button>}</div>}

      {method==="password"&&(mode==="login"?<div className="space-y-2.5"><label className="block"><span className={labelClass}>Email address</span><input id="login-email" data-testid="login-email-input" type="email" autoComplete="email" className={inputClass} value={email} onChange={event=>setEmail(event.target.value)} placeholder="you@example.com"/></label><label className="block"><span className={labelClass}>Password</span><input id="login-password" data-testid="login-password-input" type="password" autoComplete="current-password" className={inputClass} value={password} onChange={event=>setPassword(event.target.value)} placeholder="Your password" onKeyDown={event=>{if(event.key==="Enter")login.mutate()}}/></label><div className="space-y-1"><div className="flex justify-end"><Link to="/reset-password" data-testid="forgot-password-link" className="text-xs font-semibold text-sky-700 hover:underline">Forgot?</Link></div>{isSuperAdminEmail&&<button type="button" aria-expanded={adminRecoveryOpen} aria-controls="admin-recovery-form" data-testid="admin-recovery-toggle" onClick={()=>setAdminRecoveryOpen(open=>!open)} className="text-right text-[11px] font-semibold text-indigo-700 hover:underline dark:text-indigo-300">Super Admin Recovery / Set New Admin Password</button>}</div>{adminRecoveryOpen&&isSuperAdminEmail&&<div id="admin-recovery-form" className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 dark:border-indigo-900 dark:bg-indigo-950/30"><p className="text-[10px] leading-relaxed text-slate-600 dark:text-slate-300">Enter the recovery PIN configured securely on the backend. It must be a separate 16+ character secret.</p><label className="block"><span className={labelClass}>Recovery PIN</span><input data-testid="admin-recovery-pin" type="password" autoComplete="one-time-code" className={inputClass} value={adminRecoveryPin} onChange={event=>setAdminRecoveryPin(event.target.value)} /></label><label className="block"><span className={labelClass}>New password</span><input data-testid="admin-new-password" type="password" autoComplete="new-password" className={inputClass} value={adminNewPassword} onChange={event=>setAdminNewPassword(event.target.value)} /></label><label className="block"><span className={labelClass}>Confirm new password</span><input data-testid="admin-new-password-confirm" type="password" autoComplete="new-password" className={inputClass} value={adminNewPasswordConfirm} onChange={event=>setAdminNewPasswordConfirm(event.target.value)} /></label><button type="button" data-testid="admin-recovery-submit" disabled={adminQuickReset.isPending} onClick={submitAdminRecovery} className="flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-indigo-700 text-xs font-bold text-white disabled:opacity-60">{adminQuickReset.isPending?<Loader2 className="size-4 animate-spin"/>:null}{adminQuickReset.isPending?"Resetting password…":"Set New Admin Password"}</button></div>}<button type="button" data-testid="login-submit-button" disabled={login.isPending||!email||!password} onClick={()=>login.mutate()} className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-sky-600 text-sm font-bold text-white hover:bg-sky-700 disabled:opacity-60">{login.isPending?"Signing in…":"Login →"}</button></div>:<div className="space-y-2.5"><label className="block"><span className={labelClass}>Your name</span><input data-testid="signup-name-input" autoComplete="name" className={inputClass} value={name} onChange={event=>setName(event.target.value)} placeholder="Full name"/></label><label className="block"><span className={labelClass}>Email address</span><input id="signup-email" data-testid="signup-email-input" type="email" autoComplete="email" className={inputClass} value={email} onChange={event=>setEmail(event.target.value)} placeholder="you@example.com"/></label><label className="block"><span className={labelClass}>Password <span className="normal-case tracking-normal">(8+ characters)</span></span><input id="signup-password" data-testid="signup-password-input" type="password" autoComplete="new-password" className={inputClass} value={password} onChange={event=>setPassword(event.target.value)} placeholder="Create a password"/></label><button type="button" data-testid="signup-submit-button" disabled={signup.isPending||!name||!email||password.length<8} onClick={()=>signup.mutate()} className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60">{signup.isPending?"Creating account…":"Create account →"}<ArrowRight className="size-4"/></button></div>)}

      {testingOtp&&otpSent&&<p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-900">Testing OTP preview: {testingOtp}</p>}
      <p className="mt-3 text-center text-[10px] leading-relaxed text-slate-400">By continuing, you agree to our terms and privacy policy.</p>
      {!isPrivateAdminGate && isUiControlEnabled(settings?.ui_controls, "login_demo_button") && <button type="button" data-testid="demo-student-login" disabled={demo.isPending} onClick={() => demo.mutate()} className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700 transition hover:border-sky-300 hover:bg-sky-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-sky-700">
        {demo.isPending ? <Loader2 className="size-4 animate-spin"/> : null}
        {demo.isPending ? "Connecting to demo account..." : uiControlLabel(settings?.ui_controls, "login_demo_button")}
      </button>}
    </section>
    </div>
  </div>;
}

function OtpEntry({ otp, setOtp, inputRef, resendSeconds, onResend, onVerify, verifying }: { otp:string; setOtp:(value:string)=>void; inputRef:React.RefObject<HTMLInputElement|null>; resendSeconds:number; onResend:()=>void; onVerify:()=>void; verifying:boolean }) {
  return <div className="space-y-2.5"><label className="block"><span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-500">6-digit verification code</span><input ref={inputRef} data-testid="otp-code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-center text-xl font-black tracking-[.45em] text-slate-900 outline-none focus:border-sky-500 focus:ring-4 focus:ring-sky-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white" value={otp} onChange={event=>setOtp(event.target.value.replace(/\D/g,"").slice(0,6))} onKeyDown={event=>{if(event.key==="Enter"&&otp.length===6)onVerify()}} placeholder="••••••"/></label><div className="flex items-center justify-between"><button type="button" disabled={resendSeconds>0} onClick={onResend} className="text-xs font-semibold text-sky-700 disabled:text-slate-400">{resendSeconds>0?`Resend in 0:${String(resendSeconds).padStart(2,"0")}`:"Resend code"}</button><button type="button" onClick={onVerify} disabled={otp.length!==6||verifying} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-xs font-bold text-white disabled:opacity-50">{verifying?"Verifying…":<>Verify <Check className="size-3.5"/></>}</button></div></div>;
}
