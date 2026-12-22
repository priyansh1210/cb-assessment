import { createContext, useEffect, useRef, useState } from "react";

export const isCalm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Identifies the data on screen. Charts use it as a key, so they replay their entrance when the data changes.
export const Shown = createContext("");

// Turns true once, the first time the element is scrolled into view.
export function useSeen() {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setSeen(true);
        observer.disconnect();
      },
      { threshold: 0.15 },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, seen];
}

// Counts from the number shown before to the new one, and always ends on the exact value.
export function Count({ value, format }) {
  const [shown, setShown] = useState(() => (isCalm() ? value : 0));
  const current = useRef(0);
  useEffect(() => {
    if (isCalm()) return setShown(value);
    const from = current.current;
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const progress = Math.min(Math.max((now - start) / 900, 0), 1);
      current.current = progress === 1 ? value : from + (value - from) * (1 - (1 - progress) ** 4);
      setShown(current.current);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return format(shown);
}
