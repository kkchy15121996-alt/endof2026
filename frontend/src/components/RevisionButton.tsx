import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Loader2, Target } from "lucide-react";
import { ApiError, apiPost } from "@/lib/api";
import type { RevisionStart } from "@/lib/types";

// One tap: builds a personal test from the student's weakest subjects and opens it.
export default function RevisionButton({ className = "" }: { className?: string }) {
  const navigate = useNavigate();
  const start = useMutation({
    mutationFn: () => apiPost<RevisionStart>("/revision/start"),
    onSuccess: (r) => {
      toast.success(`Revision test ready — ${r.question_count} questions on ${r.subjects.join(", ")}`);
      navigate(`/test-series/${r.test_id}`);
    },
    onError: (err) => toast.error((err instanceof ApiError && (err.body as { detail?: string } | null)?.detail) || "Could not build a revision test"),
  });
  return (
    <button data-testid="start-revision-button" disabled={start.isPending} onClick={() => start.mutate()}
      className={`inline-flex items-center gap-2 rounded-full bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:-translate-y-0.5 hover:bg-rose-700 disabled:opacity-60 ${className}`}>
      {start.isPending ? <Loader2 className="size-4 animate-spin" /> : <Target className="size-4" />}
      {start.isPending ? "Building…" : "Revise weak topics"}
    </button>
  );
}
