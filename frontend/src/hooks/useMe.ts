import { useQuery } from "@tanstack/react-query";
import { ApiError, apiGet, setStoredAuthToken } from "@/lib/api";
import type { AuthResponse, UserOut } from "@/lib/types";

// "Who am I?" — null when signed out (401), undefined while loading.
export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        const response = await apiGet<AuthResponse | UserOut | null>("/auth/me");
        if (!response) return null;
        if ("token" in response) {
          setStoredAuthToken(response.token);
          return response.user;
        }
        return response;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) return null;
        throw err;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}
