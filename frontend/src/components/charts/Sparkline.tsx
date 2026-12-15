import { useId, useMemo } from 'react';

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

interface Point {
  x: number;
  y: number;
}

const VB_WIDTH = 200;
const VB_HEIGHT = 36;
const PAD_X = 3;
const PAD_Y = 3;

function buildSmoothRunPath(run: Point[]): string {
  if (run.length < 2) return '';
  let segment = `M ${run[0]!.x.toFixed(2)} ${run[0]!.y.toFixed(2)} `;
  if (run.length === 2) {
    segment += `L ${run[1]!.x.toFixed(2)} ${run[1]!.y.toFixed(2)} `;
    return segment;
  }
  for (let j = 1; j < run.length - 1; j += 1) {
    const midX = (run[j]!.x + run[j + 1]!.x) / 2;
    const midY = (run[j]!.y + run[j + 1]!.y) / 2;
    segment += `Q ${run[j]!.x.toFixed(2)} ${run[j]!.y.toFixed(2)} ${midX.toFixed(2)} ${midY.toFixed(2)} `;
  }
  const tail = run[run.length - 1]!;
  segment += `L ${tail.x.toFixed(2)} ${tail.y.toFixed(2)} `;
  return segment;
}

export function Sparkline({
  data,
  color = 'var(--series-1)',
  height = 24,
  fill = false,
  showDot = true,
  min,
  max,
  className,
}: SparklineProps) {
  const reactId = useId();
  const gradientId = `sparkline-fill-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const { path, area, dot, singlePoint, isolatedPoints, isSparse } = useMemo(() => {
    const values = data
      .map((value, index) =>
        value !== null && value !== undefined && Number.isFinite(value) ? { index, value } : null,
      )
      .filter((item): item is { index: number; value: number } => item !== null);

    if (values.length === 0) {
      return { path: '', area: '', dot: null, singlePoint: null, isolatedPoints: [] as Point[], isSparse: true };
    }

    const lo = min ?? Math.min(...values.map((item) => item.value));
    const hi = max ?? Math.max(...values.map((item) => item.value));
    const isFlat = hi === lo;
    const span = Math.max(1, data.length - 1);

    const resolveY = (value: number) => {
      if (isFlat) {
        if (min !== undefined && lo === min) return VB_HEIGHT - PAD_Y;
        if (max !== undefined && hi === max) return PAD_Y;
        return VB_HEIGHT / 2;
      }
      const ratio = Math.min(1, Math.max(0, (value - lo) / (hi - lo)));
      return VB_HEIGHT - PAD_Y - ratio * (VB_HEIGHT - PAD_Y * 2);
    };

    const toPt = (index: number, value: number): Point => ({
      x: data.length <= 1 ? VB_WIDTH / 2 : PAD_X + (index / span) * (VB_WIDTH - PAD_X * 2),
      y: resolveY(value),
    });

    if (values.length === 1) {
      const only = values[0]!;
      return {
        path: '',
        area: '',
        dot: null,
        singlePoint: toPt(only.index, only.value),
        isolatedPoints: [] as Point[],
        isSparse: true,
      };
    }

    const runs: Point[][] = [];
    let currentRun: Point[] = [];
    for (let i = 0; i < data.length; i += 1) {
      const val = data[i];
      if (val === null || val === undefined || !Number.isFinite(val)) {
        if (currentRun.length > 0) runs.push(currentRun);
        currentRun = [];
      } else {
        currentRun.push(toPt(i, val));
      }
    }
    if (currentRun.length > 0) runs.push(currentRun);

    let linePath = '';
    let areaPath = '';
    const isolated: Point[] = [];
    for (const run of runs) {
      if (run.length === 1) {
        isolated.push(run[0]!);
        continue;
      }
      const runPath = buildSmoothRunPath(run);
      linePath += runPath;
      if (fill) {
        const first = run[0]!;
        const last = run[run.length - 1]!;
        areaPath += `${runPath} L ${last.x.toFixed(2)} ${VB_HEIGHT} L ${first.x.toFixed(2)} ${VB_HEIGHT} Z `;
      }
    }

    const lastValue = values[values.length - 1]!;
    const endpoint = toPt(lastValue.index, lastValue.value);
    const filteredIsolated = showDot
      ? isolated.filter((pt) => pt.x !== endpoint.x || pt.y !== endpoint.y)
      : isolated;

    return {
      path: linePath.trim(),
      area: areaPath.trim(),
      dot: showDot ? endpoint : null,
      singlePoint: null,
      isolatedPoints: filteredIsolated,
      isSparse: false,
    };
  }, [data, fill, showDot, min, max]);

  return (
    <svg
      viewBox={`0 0 ${VB_WIDTH} ${VB_HEIGHT}`}
      preserveAspectRatio="none"
      className={className}
      style={{ width: '100%', height }}
      role="img"
      aria-hidden="true"
    >
      {fill && area && (
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.18} />
            <stop offset="100%" stopColor={color} stopOpacity={0.01} />
          </linearGradient>
        </defs>
      )}
      {isSparse && (
        <line
          x1={PAD_X}
          y1={VB_HEIGHT / 2}
          x2={VB_WIDTH - PAD_X}
          y2={VB_HEIGHT / 2}
          stroke="var(--line-strong)"
          strokeWidth={1}
          strokeDasharray="3 3"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {singlePoint && (
        <circle cx={singlePoint.x} cy={singlePoint.y} r={2.4} fill={color} />
      )}
      {fill && area && <path d={area} fill={`url(#${gradientId})`} />}
      {path && (
        <path
          d={path}
          fill="none"
          stroke={color}
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {isolatedPoints.map((pt, idx) => (
        <circle key={idx} cx={pt.x} cy={pt.y} r={1.8} fill={color} />
      ))}
      {dot && <circle cx={dot.x} cy={dot.y} r={2.2} fill={color} />}
    </svg>
  );
}
