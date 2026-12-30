import { Navigate } from "react-router-dom";
import { useMe } from "@/hooks/useMe";
import { PageLoader } from "@/components/AppShell";
import { canAccessAdmin } from "@/lib/persistedUser";

// Gates signed-in pages. On the static CDN build (no backend) the /auth/me call fails,
// so we treat a hard network error the same as signed-out — never a blank page.
export default function RequireAuth({ children, redirectTo = "/login" }: { children: React.ReactNode; redirectTo?: string }) {
  const { data: me, isLoading, isError } = useMe();
  if (isLoading) return <PageLoader label="Checking your session" />;
  if (isError || me === null) return <Navigate to={redirectTo} replace />;
  return <>{children}</>;
}

export function RequireAdmin({ children }: { children: React.ReactNode }) {
  const { data: me, isLoading, isError } = useMe();
  if (isLoading && !me) return <PageLoader label="Checking your permissions" />;
  if (!me || (isError && !canAccessAdmin(me))) return <Navigate to="/login" replace />;
  if (!canAccessAdmin(me)) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

export function RequirePartner({ children }: { children: React.ReactNode }) {
  const { data: me, isLoading, isError } = useMe();
  if (isLoading) return <PageLoader label="Checking partner permissions" />;
  if (isError || !me) return <Navigate to="/login" replace />;
  if (me.role !== "partner") return <Navigate to="/" replace />;
  return <>{children}</>;
}
