import { apiPost, setStoredAuthToken } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import type { AuthResponse } from "@/lib/types";
import { clearPersistedUserSnapshot, persistUserSnapshot } from "@/lib/persistedUser";

export function beginSession(session: AuthResponse): void {
  setStoredAuthToken(session.token);
  persistUserSnapshot(session.user);
  queryClient.setQueryData(["me"], session.user);
  void queryClient.invalidateQueries();
}

export async function endSession(redirect = "/"): Promise<void> {
  try {
    await apiPost("/auth/logout");
  } finally {
    setStoredAuthToken(null);
    clearPersistedUserSnapshot();
    queryClient.clear();
    window.location.assign(redirect);
  }
}
