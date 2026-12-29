import { useQuery } from "@tanstack/react-query";
import { useMe } from "@/hooks/useMe";
import { apiGet } from "@/lib/api";
import type { AlertFeed, AlertPrefs, MyAccess } from "@/lib/types";

export function useAccess() {
  const { data: me } = useMe();
  return useQuery({ queryKey: ["billing", "me"], queryFn: () => apiGet<MyAccess>("/billing/me"), enabled: !!me, staleTime: 30_000 });
}

export function useAlertFeed() {
  const { data: me } = useMe();
  return useQuery({ queryKey: ["alerts", "feed"], queryFn: () => apiGet<AlertFeed>("/alerts/feed"), enabled: !!me, refetchInterval: 60_000 });
}

export function useAlertPrefs() {
  const { data: me } = useMe();
  return useQuery({ queryKey: ["alerts", "prefs"], queryFn: () => apiGet<AlertPrefs>("/alerts/prefs"), enabled: !!me });
}
