import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { MailCheck } from "lucide-react";
import { ApiError, apiPost } from "@/lib/api";
import { Logo, SiteFooter } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function detailOf(err: unknown, fallback: string): string {
  const detail = err instanceof ApiError ? (err.body as { detail?: unknown } | null)?.detail : null;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail.length > 0) return (detail[0] as { msg?: string }).msg ?? fallback;
  return fallback;
}

/** /reset-password → ask for the email; /reset-password?token=… → choose a new password. */
export default function ResetPassword() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const token = params.get("token");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sent, setSent] = useState(false);

  const request = useMutation({
    mutationFn: () => apiPost<{ ok: boolean }>("/auth/forgot-password", { email }),
    onSuccess: () => setSent(true),
    onError: (err) => toast.error(detailOf(err, "Could not send the link — try again")),
  });

  const reset = useMutation({
    mutationFn: () => apiPost<{ ok: boolean }>("/auth/reset-password", { token, new_password: password }),
    onSuccess: () => {
      toast.success("Password updated — log in with your new password");
      navigate("/login");
    },
    onError: (err) => toast.error(detailOf(err, "Could not reset the password — try again")),
  });

  return (
    <>
    <div className="flex min-h-svh flex-col items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <Logo />
        {token ? (
          <div className="mt-8 space-y-4" data-testid="reset-password-form">
            <h1 className="font-heading text-2xl tracking-tight text-slate-900">Choose a new password</h1>
            <div className="space-y-2">
              <Label htmlFor="reset-new-password">New password (min 8 characters)</Label>
              <Input id="reset-new-password" data-testid="reset-new-password-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <Button
              data-testid="reset-password-submit-button"
              className="w-full rounded-full bg-sky-600 hover:bg-sky-700"
              size="lg"
              disabled={reset.isPending || password.length < 8}
              onClick={() => reset.mutate()}
            >
              {reset.isPending ? "Saving…" : "Save new password"}
            </Button>
          </div>
        ) : sent ? (
          <div className="mt-8 space-y-3" data-testid="forgot-password-sent">
            <MailCheck className="size-10 text-emerald-600" />
            <h1 className="font-heading text-2xl tracking-tight text-slate-900">Check your inbox</h1>
            <p className="text-sm text-slate-600">
              If an account exists for <strong>{email}</strong>, a reset link is on its way. It works once and expires in 30 minutes. Check spam if you don't see it.
            </p>
          </div>
        ) : (
          <div className="mt-8 space-y-4" data-testid="forgot-password-form">
            <h1 className="font-heading text-2xl tracking-tight text-slate-900">Forgot your password?</h1>
            <p className="text-sm text-slate-500">Enter your account email and we'll send you a link to set a new one.</p>
            <div className="space-y-2">
              <Label htmlFor="forgot-email">Email</Label>
              <Input id="forgot-email" data-testid="forgot-email-input" type="email" placeholder="aspirant@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <Button
              data-testid="forgot-password-submit-button"
              className="w-full rounded-full bg-sky-600 hover:bg-sky-700"
              size="lg"
              disabled={request.isPending || !email}
              onClick={() => request.mutate()}
            >
              {request.isPending ? "Sending…" : "Send reset link"}
            </Button>
          </div>
        )}
        <p className="mt-6 text-center text-xs text-slate-400">
          <Link to="/login" data-testid="reset-back-to-login" className="text-sky-600 hover:underline">Back to login</Link>
        </p>
      </div>
    </div>
    <SiteFooter />
    </>
  );
}
