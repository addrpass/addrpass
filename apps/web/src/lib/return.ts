import { useEffect, useState } from "react";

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

/**
 * A link between the sign-in and registration pages. It carries the return
 * target along, so a visitor who came from a request and has no account yet
 * still ends up back at that request.
 */
export function useReturnLink(path: string): string {
  const [href, setHref] = useState(path);
  // Read after mount: while a page is first rendered during a client-side
  // navigation, the address bar still shows the page that was left.
  useEffect(() => {
    const back = safeReturnPath();
    setHref(back ? `${path}?return=${encodeURIComponent(back)}` : path);
  }, [path]);
  return href;
}

/**
 * Where to send a visitor after sign-in or registration. An account whose
 * email is not verified goes to the code screen first, keeping its return link.
 */
export function afterAuthPath(emailVerified: boolean): string {
  if (emailVerified) return safeReturnPath() ?? "/dashboard";
  const back = safeReturnPath();
  return back ? `/verify?return=${encodeURIComponent(back)}` : "/verify";
}
