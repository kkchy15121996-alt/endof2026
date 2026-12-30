import type { UserOut } from "@/lib/types";

const USER_SNAPSHOT_KEY = "kr_user_snapshot";
const SUPER_ADMIN_EMAIL = "kkchy15121996@gmail.com";

export function persistUserSnapshot(user: UserOut): void {
  if (typeof window === "undefined") return;
  const identity: Pick<UserOut, "id" | "name" | "email" | "role" | "is_admin"> = {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    is_admin: user.is_admin,
  };
  window.localStorage.setItem(USER_SNAPSHOT_KEY, JSON.stringify(identity));
}

export function getPersistedUserSnapshot(): UserOut | null {
  if (typeof window === "undefined") return null;
  try {
    const value = JSON.parse(window.localStorage.getItem(USER_SNAPSHOT_KEY) || "null") as Partial<UserOut> | null;
    if (!value || typeof value.id !== "string" || typeof value.email !== "string" || typeof value.role !== "string") return null;
    return {
      id: value.id,
      name: typeof value.name === "string" ? value.name : value.email,
      email: value.email,
      role: value.role as UserOut["role"],
      is_admin: value.is_admin,
      streak_count: value.streak_count ?? 0,
      streak_last: value.streak_last ?? null,
      xp: value.xp ?? 0,
      created_at: value.created_at ?? "",
    };
  } catch {
    return null;
  }
}

export function clearPersistedUserSnapshot(): void {
  if (typeof window !== "undefined") window.localStorage.removeItem(USER_SNAPSHOT_KEY);
}

export function isControlPanelUser(user: Pick<UserOut, "role" | "email" | "is_admin"> | null | undefined): boolean {
  return Boolean(user && (user.role === "admin" || user.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL));
}

export function canAccessAdmin(user: Pick<UserOut, "role" | "email" | "is_admin"> | null | undefined): boolean {
  return Boolean(user && (user.role === "admin" || user.role === "manager" || user.is_admin || user.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL));
}
