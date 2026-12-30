import { useQuery } from "@tanstack/react-query";
import { ApiError, apiGet, setStoredAuthToken } from "@/lib/api";
import type { AuthResponse, UserOut } from "@/lib/types";
import { clearPersistedUserSnapshot, getPersistedUserSnapshot, isControlPanelUser, persistUserSnapshot } from "@/lib/persistedUser";

// "Who am I?" — null when signed out (401), undefined while loading.
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    initialData: getPersistedUserSnapshot() ?? undefined,
    initialDataUpdatedAt: 0,
    queryFn: async () => {
      try {
        const response = await apiGet<AuthResponse | UserOut | null>("/auth/me");
        if (!response) {
          setStoredAuthToken(null);
          clearPersistedUserSnapshot();
          return null;
        }
        if ("token" in response) {
          setStoredAuthToken(response.token);
          persistUserSnapshot(response.user);
          return response.user;
        }
        if (response) persistUserSnapshot(response);
        return response;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setStoredAuthToken(null);
          clearPersistedUserSnapshot();
          return null;
        }
        const cached = getPersistedUserSnapshot();
        if (isControlPanelUser(cached)) return cached;
        throw err;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}
