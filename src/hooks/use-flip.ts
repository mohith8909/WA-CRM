"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * FLIP reordering for a list: when items change position between
 * renders (a chat jumps to the top on a new message, a row leaves the
 * reply queue), each moved item slides from where it was to where it
 * is now instead of jumping. Only transform is animated, never layout
 * properties, so it stays smooth on weak phones.
 *
 * Mark each item with `data-flip-key="<stable id>"` inside the
 * container. Items that are new or leaving are left alone. The OS
 * "reduce motion" setting collapses the transition to instant through
 * the global rule in globals.css.
 *
 * `version` should change whenever the list order may have changed
 * (for example the joined ids); the hook measures after every render
 * in which it changes.
 */
export function useFlip(
  containerRef: RefObject<HTMLElement | null>,
  version: string,
  durationMs = 300,
): void {
  const positions = useRef(new Map<string, number>());

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const items = Array.from(
      container.querySelectorAll<HTMLElement>("[data-flip-key]"),
    );
    const next = new Map<string, number>();
    for (const el of items) {
      const key = el.dataset.flipKey;
      if (!key) continue;
      const top = el.getBoundingClientRect().top;
      next.set(key, top);
      const before = positions.current.get(key);
      if (before === undefined) continue;
      const delta = before - top;
      if (Math.abs(delta) < 1) continue;
      // Invert: put it back where it was, then play to its new place.
      el.style.transition = "none";
      el.style.transform = `translateY(${delta}px)`;
      // Force the browser to apply the inverted position first.
      void el.offsetHeight;
      el.style.transition = `transform ${durationMs}ms var(--motion-ease)`;
      el.style.transform = "";
      const cleanup = () => {
        el.style.transition = "";
        el.removeEventListener("transitionend", cleanup);
      };
      el.addEventListener("transitionend", cleanup);
    }
    positions.current = next;
  }, [containerRef, version, durationMs]);
}
