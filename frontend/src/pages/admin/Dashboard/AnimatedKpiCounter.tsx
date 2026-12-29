import { useEffect, useRef, useState, type ReactNode } from 'react';

export function AnimatedKpiCounter({
  value,
  formatter,
  unavailable = false,
}: {
  value: number | null;
  formatter: (n: number) => ReactNode;
  unavailable?: boolean;
}) {
  const [displayValue, setDisplayValue] = useState(0);
  const current = useRef(0);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const target = !unavailable && value != null && Number.isFinite(value) ? value : null;

  useEffect(() => {
    if (target === null || reduced || current.current === target) return;
    const start = current.current;
    const startedAt = performance.now();
    let frame: number;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - startedAt) / 600));
      current.current = t === 1 ? target : Math.round(start + (target - start) * t * (2 - t));
      setDisplayValue(current.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, reduced]);

  if (target === null) return <>—</>;
  return <>{formatter(reduced ? target : displayValue)}</>;
}
