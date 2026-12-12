/**
 * The `return` query parameter sends a visitor back where they came from after
 * sign-in (the consent screen uses it). Only same-origin targets are honored,
 * so a crafted link cannot bounce a signed-in user to another site.
 */
export function safeReturnPath(): string | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("return");
  if (!raw) return null;
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}
