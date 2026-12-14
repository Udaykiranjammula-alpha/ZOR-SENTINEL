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
    const valid = data.map((value, index) => (value === null ? null : { index, value }));
    const values = valid.filter((item): item is { index: number; value: number } => item !== null);
    if (values.length < 2) return { path: '', area: '', dot: null };
    const lo = min ?? Math.min(...values.map((item) => item.value));
    const hi = max ?? Math.max(...values.map((item) => item.value));
    const range = hi - lo || 1;
    const width = Math.max(2, data.length - 1);
    const points = values.map((item) => ({
      x: (item.index / width) * 100,
      y: 100 - ((item.value - lo) / range) * 100,
    }));
    // Build path with gaps for null runs.
    let d = '';
    let currentRun: typeof points = [];
    const runs: Array<typeof points> = [];
    for (let i = 0; i < data.length; i += 1) {
      if (data[i] === null) {
        if (currentRun.length > 0) runs.push(currentRun);
        currentRun = [];
      } else {
        currentRun.push(points[i]!);
      }
    }
    if (currentRun.length > 0) runs.push(currentRun);
    for (const run of runs) {
      d += `M ${run[0]!.x.toFixed(2)} ${run[0]!.y.toFixed(2)} `;
      for (const point of run.slice(1)) d += `L ${point.x.toFixed(2)} ${point.y.toFixed(2)} `;
    }
    let areaPath = '';
    if (fill && runs.length > 0) {
      const first = runs[0]![0]!;
      const last = runs[runs.length - 1]![runs[runs.length - 1]!.length - 1]!;
      areaPath = `${d} L ${last.x.toFixed(2)} 100 L ${first.x.toFixed(2)} 100 Z`;
    }
    const last = values[values.length - 1]!;
    const dotPoint = { x: (last.index / width) * 100, y: 100 - ((last.value - lo) / range) * 100 };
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
      {path && <path d={path} fill="none" stroke={color} strokeWidth={1.4} vectorEffect="non-scaling-stroke" />}
      {dot && <circle cx={dot.x} cy={dot.y} r={1.6} fill={color} vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}
