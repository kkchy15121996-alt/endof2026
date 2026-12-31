import { LifeBuoy } from "lucide-react";
import { Link } from "react-router-dom";
import { useMe } from "@/hooks/useMe";
import { resolveHelpRole, type HelpRole } from "@/lib/helpRoles";

export default function HelpSupportLink({ forcedRole, compact = false, className = "" }: { forcedRole?: HelpRole; compact?: boolean; className?: string }) {
  const { data: me } = useMe();
  const role = resolveHelpRole(me, forcedRole);
  return <Link to={`/help?role=${role}`} data-testid="help-support-link" className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-black transition hover:-translate-y-0.5 ${compact ? "" : ""} ${className}`}><LifeBuoy className="size-4"/><span>Help &amp; Support</span></Link>;
}
