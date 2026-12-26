import { useRef, useLayoutEffect } from "react";

// Retained cards move to their next slot without replacing buttons or open details.
// Use grid-relative offsets so scrolling and the changing height of filters are ignored.
export function useDishMotion(order: string) {
  const grid = useRef<HTMLDivElement>(null);
  const previous = useRef(new Map<Element, { left: number; top: number }>());
  useLayoutEffect(() => {
    const positions = new Map<Element, { left: number; top: number }>();
    const animations: Animation[] = [];
    if (
      grid.current &&
      matchMedia("(prefers-reduced-motion: no-preference)").matches
    ) {
      for (const card of grid.current.querySelectorAll<HTMLElement>(".dish")) {
        const left = card.offsetLeft,
          top = card.offsetTop;
        positions.set(card, { left, top });
        const was = previous.current.get(card);
        if (!was || (was.left === left && was.top === top)) continue;
        // Keep long reorders local, especially in a single column on phones.
        const dx = was.left - left,
          dy = was.top - top;
        const distance = Math.hypot(dx, dy);
        const scale = Math.min(1, 48 / distance);
        animations.push(
          card.animate(
            [
              {
                transform:
                  "translate(" + dx * scale + "px," + dy * scale + "px)",
                opacity: 0.65,
              },
              { transform: "none", opacity: 1 },
            ],
            { duration: 240, easing: "cubic-bezier(.2,.8,.2,1)" },
          ),
        );
      }
    }
    previous.current = positions;
    return () => animations.forEach((animation) => animation.cancel());
  }, [order]);
  return grid;
}
