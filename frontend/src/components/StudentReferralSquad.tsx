import { useQuery } from "@tanstack/react-query";
import { MessageCircle, Users } from "lucide-react";
import { apiGet } from "@/lib/api";

type ReferralData = { code: string; invite_url: string; successful_referrals: number; coins_earned: number; coins_per_referral: number };
export default function StudentReferralSquad() {
  const referral = useQuery({ queryKey: ["student-referrals", "me"], queryFn: () => apiGet<ReferralData>("/student/referral/me") });
  const data = referral.data;
  const share = async () => {
    if (!data) return;
    const message = `Join my KapaGlobal Student Referral Squad! Sign up with my invite and we both earn ${data.coins_per_referral} KapaCoins: ${data.invite_url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  };
  return <section className="flex flex-wrap items-center gap-4 rounded-3xl border border-indigo-200 bg-gradient-to-r from-indigo-50 to-white p-5"><span className="grid size-11 place-items-center rounded-2xl bg-indigo-100 text-indigo-800"><Users className="size-5"/></span><div className="min-w-0 flex-1"><p className="text-xs font-black uppercase tracking-widest text-indigo-700">Student Referral Squad</p><p className="mt-1 text-sm font-bold">Code <span className="font-mono">{data?.code ?? "…"}</span> · {data?.successful_referrals ?? 0} successful invites · {data?.coins_earned ?? 0} coins earned</p><p className="mt-1 text-xs text-slate-500">Both students receive {data?.coins_per_referral ?? 100} coins when a referred student registers.</p></div><button type="button" disabled={!data} onClick={() => void share()} className="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-black text-white disabled:opacity-50"><MessageCircle className="size-4"/>Invite on WhatsApp</button></section>;
}
