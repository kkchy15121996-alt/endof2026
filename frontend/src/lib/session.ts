// Session boundary: cookie auth means the server holds the session; this module only
// resets the react-query cache when a session starts or ends (lib owns the cache).
import { apiPost } from "@/lib/api";
import { queryClient } from "@/lib/queryClient";

export async function beginSession(): Promise<void> {
  await queryClient.invalidateQueries();
}

export async function endSession(redirect = "/"): Promise<void> {
  try {
    await apiPost("/auth/logout");
  } finally {
    queryClient.clear();
    window.location.assign(redirect);
  }
}
