export type CrmSheetRow = {
  kind: string;
  [key: string]: string | number | boolean | null | undefined;
};

export async function forwardCrmRow(webhookUrl: string | undefined, row: CrmSheetRow): Promise<boolean> {
  const destination = webhookUrl?.trim();
  if (!destination) return false;
  let parsed: URL;
  try {
    parsed = new URL(destination);
  } catch {
    throw new Error("The Google Sheets webhook URL is invalid");
  }
  if (
    parsed.protocol !== "https:"
    || parsed.hostname !== "script.google.com"
    || !/^\/macros\/s\/[A-Za-z0-9_-]+\/exec\/?$/.test(parsed.pathname)
  ) {
    throw new Error("The Google Sheets webhook must be a deployed Apps Script /exec URL");
  }
  await fetch(parsed.toString(), {
    method: "POST",
    mode: "no-cors",
    headers: { "Content-Type": "text/plain;charset=UTF-8" },
    body: JSON.stringify(row),
    keepalive: true,
  });
  return true;
}
