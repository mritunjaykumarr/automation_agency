'use client';

import { useEffect } from 'react';

/**
 * Lenis smooth scrolling — scoped to the landing page ONLY (mounted inside
 * <LandingPage/>, never in the root layout, so the dashboard/login keep native
 * scroll). Renders nothing.
 *
 * - Bails out immediately under prefers-reduced-motion.
 * - Runs a rAF loop and syncs Lenis into GSAP's ScrollTrigger.
 * - Routes in-page anchor clicks (a[href^="#"]) through lenis.scrollTo.
 */
export function SmoothScroll() {
  useEffect(() => {
    // Respect reduced-motion: never take over the native scroll.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let lenis: InstanceType<typeof import('lenis').default> | null = null;
    let rafId = 0;
    let unsubscribeScroll: (() => void) | undefined;
    let cancelled = false;

    const HEADER_OFFSET = 24;

    const onAnchorClick = (e: MouseEvent) => {
      const anchor = (e.target as HTMLElement | null)?.closest?.('a[href^="#"]') as
        | HTMLAnchorElement
        | null;
      if (!anchor) return;
      const hash = anchor.getAttribute('href');
      if (!hash || hash === '#') return;
      const target = document.querySelector(hash);
      if (!target || !lenis) return;
      e.preventDefault();
      lenis.scrollTo(target as HTMLElement, { offset: -HEADER_OFFSET });
    };

    (async () => {
      const Lenis = (await import('lenis')).default;
      if (cancelled) return;

      lenis = new Lenis({
        duration: 1.05,
        // exponential ease-out
        easing: (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
        smoothWheel: true,
        touchMultiplier: 1.6,
      });

      // Keep ScrollTrigger's cached positions in step with Lenis' virtual scroll.
      try {
        const { ScrollTrigger } = await import('gsap/ScrollTrigger');
        if (cancelled) return;
        unsubscribeScroll = lenis.on('scroll', () => ScrollTrigger.update());
      } catch {
        /* ScrollTrigger is optional here; smooth scrolling still works without it */
      }

      const raf = (time: number) => {
        lenis?.raf(time);
        rafId = requestAnimationFrame(raf);
      };
      rafId = requestAnimationFrame(raf);

      document.addEventListener('click', onAnchorClick);
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      document.removeEventListener('click', onAnchorClick);
      unsubscribeScroll?.();
      lenis?.destroy();
    };
  }, []);

  return null;
}
