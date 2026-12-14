import { useMemo } from 'react';

interface SparklineProps {
  data: Array<number | null>;
  color?: string;
  height?: number;
  fill?: boolean;
  showDot?: boolean;
  min?: number;
  max?: number;
  className?: string;
}

export function Sparkline({ data, color = 'var(--series-1)', height = 24, fill = false, showDot = true, min, max, className }: SparklineProps) {
  const { path, area, dot } = useMemo(() => {
    const values = data
      .map((value, index) => (value === null ? null : { index, value }))
      .filter((item): item is { index: number; value: number } => item !== null);
    if (values.length < 2) return { path: '', area: '', dot: null };

    const lo = min ?? Math.min(...values.map((item) => item.value));
    const hi = max ?? Math.max(...values.map((item) => item.value));
    const range = hi - lo || 1;
    const width = Math.max(2, data.length - 1);

    const toPt = (index: number, value: number) => ({
      x: (index / width) * 100,
      // Inset vertically slightly so 0% / 100% strokes and endpoint dots are never clipped.
      y: 95 - ((value - lo) / range) * 90,
    });

    const runs: Array<Array<{ x: number; y: number }>> = [];
    let currentRun: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < data.length; i += 1) {
      const val = data[i];
      if (val === null || val === undefined) {
        if (currentRun.length > 0) runs.push(currentRun);
        currentRun = [];
      } else {
        currentRun.push(toPt(i, val));
      }
    }
    if (currentRun.length > 0) runs.push(currentRun);

    let d = '';
    for (const run of runs) {
      if (run.length === 1) continue;
      d += `M ${run[0]!.x.toFixed(2)} ${run[0]!.y.toFixed(2)} `;
      if (run.length === 2) {
        d += `L ${run[1]!.x.toFixed(2)} ${run[1]!.y.toFixed(2)} `;
      } else {
        for (let j = 1; j < run.length - 1; j += 1) {
          const midX = (run[j]!.x + run[j + 1]!.x) / 2;
          const midY = (run[j]!.y + run[j + 1]!.y) / 2;
          d += `Q ${run[j]!.x.toFixed(2)} ${run[j]!.y.toFixed(2)} ${midX.toFixed(2)} ${midY.toFixed(2)} `;
        }
        const tail = run[run.length - 1]!;
        d += `L ${tail.x.toFixed(2)} ${tail.y.toFixed(2)} `;
      }
    }

    let areaPath = '';
    if (fill && d && runs.length > 0) {
      const validRuns = runs.filter((r) => r.length > 1);
      if (validRuns.length > 0) {
        const first = validRuns[0]![0]!;
        const lastRun = validRuns[validRuns.length - 1]!;
        const last = lastRun[lastRun.length - 1]!;
        areaPath = `${d} L ${last.x.toFixed(2)} 100 L ${first.x.toFixed(2)} 100 Z`;
      }
    }

    const last = values[values.length - 1]!;
    const dotPoint = toPt(last.index, last.value);
    return { path: d, area: areaPath, dot: showDot ? dotPoint : null };
  }, [data, fill, showDot, min, max]);

  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className={className}
      style={{ width: '100%', height }}
      role="img"
      aria-hidden="true"
    >
      {fill && area && <path d={area} fill={color} opacity={0.12} />}
      {path && <path d={path} fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
      {dot && <circle cx={dot.x} cy={dot.y} r={1.8} fill={color} vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}
