import { apiPost, setStoredAuthToken } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";
import type { AuthResponse } from "@/lib/types";

export function beginSession(session: AuthResponse): void {
  setStoredAuthToken(session.token);
  queryClient.setQueryData(["me"], session.user);
  void queryClient.invalidateQueries();
}

export async function endSession(redirect = "/"): Promise<void> {
  try {
    await apiPost("/auth/logout");
  } finally {
    setStoredAuthToken(null);
    queryClient.clear();
    window.location.assign(redirect);
  }
}
