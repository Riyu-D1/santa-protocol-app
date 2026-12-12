"use client";

import { useEffect } from "react";

export function AutoOpenSms({ href }: { href: string }) {
  useEffect(() => {
    const isIphone = /iPhone|iPod/.test(window.navigator.userAgent);
    if (!isIphone || document.visibilityState !== "visible") return;

    const timer = window.setTimeout(() => {
      window.location.href = href;
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [href]);

  return null;
}
