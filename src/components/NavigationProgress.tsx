"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

const CORE_ROUTES = ["/", "/menu", "/cart", "/profile"];

export function NavigationProgress() {
  const pathname = usePathname();
  const router = useRouter();
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastPathRef = useRef(pathname);

  // Prefetch core storefront tabs once idle so switching tabs is instantaneous
  useEffect(() => {
    const prefetchCore = () => {
      CORE_ROUTES.forEach((route) => {
        if (route !== pathname) {
          try {
            router.prefetch(route);
          } catch {}
        }
      });
    };

    const id = setTimeout(prefetchCore, 400);
    return () => clearTimeout(id);
  }, [pathname, router]);

  // Complete bar whenever pathname updates
  useEffect(() => {
    if (lastPathRef.current !== pathname) {
      lastPathRef.current = pathname;
      if (intervalRef.current) clearInterval(intervalRef.current);
      if (timerRef.current) clearTimeout(timerRef.current);

      setProgress(100);
      timerRef.current = setTimeout(() => {
        setVisible(false);
        setProgress(0);
      }, 180);
    }
  }, [pathname]);

  // Listen to internal anchor clicks to start smooth progress bar immediately (0ms feedback)
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest("a");
      if (!anchor) return;

      const href = anchor.getAttribute("href");
      if (
        !href ||
        href.startsWith("#") ||
        href.startsWith("http") ||
        href.startsWith("mailto:") ||
        href.startsWith("tel:") ||
        anchor.target === "_blank" ||
        anchor.hasAttribute("download")
      ) {
        return;
      }

      const nextPath = href.split("?")[0].split("#")[0];
      if (!nextPath || nextPath === pathname) return;

      if (intervalRef.current) clearInterval(intervalRef.current);
      if (timerRef.current) clearTimeout(timerRef.current);

      setVisible(true);
      setProgress(22);

      intervalRef.current = setInterval(() => {
        setProgress((prev) => (prev < 88 ? prev + (90 - prev) * 0.2 : prev));
      }, 120);

      // Safety cleanup in case navigation is aborted or redirected back to same path
      timerRef.current = setTimeout(() => {
        if (intervalRef.current) clearInterval(intervalRef.current);
        setVisible(false);
        setProgress(0);
      }, 6000);
    };

    document.addEventListener("click", handleClick, true);
    return () => {
      document.removeEventListener("click", handleClick, true);
      if (intervalRef.current) clearInterval(intervalRef.current);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [pathname]);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed top-0 left-0 right-0 z-[100] h-[3px] pointer-events-none bg-transparent"
    >
      <div
        className="h-full bg-gradient-to-r from-[#064e3b] via-[#d4af37] to-[#f5d061] transition-[width] duration-150 ease-out shadow-[0_0_8px_rgba(212,175,55,0.7)]"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}
