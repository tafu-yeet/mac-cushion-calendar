"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Re-fetches the page's server data every few minutes, so "on now" stays true while the tab is open.
 * Only while someone can see it: a tab left in the background skips its refreshes, and catches up
 * once when it's shown again, instead of asking the server every few minutes all night.
 */
export function AutoRefresh({ minutes = 5 }: { minutes?: number }) {
  const router = useRouter();
  useEffect(() => {
    const every = minutes * 60 * 1000;
    let last = Date.now();
    const refresh = () => {
      // A second of slack: the interval can fire a hair before "every" has passed.
      if (document.visibilityState !== "visible" || Date.now() - last < every - 1000) return;
      last = Date.now();
      router.refresh();
    };
    const timer = setInterval(refresh, every);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, minutes]);
  return null;
}
