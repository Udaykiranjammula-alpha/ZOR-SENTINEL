import { useEffect, useRef, type CSSProperties } from 'react';
import * as echarts from 'echarts/core';
import { LineChart, BarChart } from 'echarts/charts';
import {
  GridComponent,
  TooltipComponent,
  AxisPointerComponent,
  LegendComponent,
  DataZoomComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import clsx from 'clsx';

echarts.use([LineChart, BarChart, GridComponent, TooltipComponent, AxisPointerComponent, LegendComponent, DataZoomComponent, CanvasRenderer]);

export interface EChartOption {
  [key: string]: unknown;
}

interface EChartProps {
  option: EChartOption;
  height?: number;
  className?: string;
  style?: CSSProperties;
  onInit?: (instance: echarts.ECharts) => void;
}

function readThemeTokens(): Record<string, string> {
  const styles = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  return {
    '--ink': pick('--ink', '#1D1D1F'),
    '--ink-muted': pick('--ink-muted', '#86868B'),
    '--ink-faint': pick('--ink-faint', '#AEAEB2'),
    '--surface': pick('--surface', '#FFFFFF'),
    '--line': pick('--line', '#E5E5EA'),
    '--accent': pick('--accent', '#007AFF'),
    '--series-1': pick('--series-1', '#3B82F6'),
    '--series-2': pick('--series-2', '#10B981'),
    '--series-3': pick('--series-3', '#F59E0B'),
    '--series-4': pick('--series-4', '#6366F1'),
    '--ok': pick('--ok', '#16A34A'),
    '--warn': pick('--warn', '#D97706'),
    '--bad': pick('--bad', '#DC2626'),
  };
}

function resolveCssVars(value: unknown, tokens: Record<string, string>): unknown {
  if (typeof value === 'string') {
    const match = /^var\((--[a-zA-Z0-9-]+)\)$/.exec(value.trim());
    if (match && match[1]) {
      return tokens[match[1]] ?? getComputedStyle(document.documentElement).getPropertyValue(match[1]).trim() ?? value;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveCssVars(item, tokens));
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = resolveCssVars(v, tokens);
    }
    return out;
  }
  return value;
}

function buildMergedOption(rawOption: EChartOption): Record<string, unknown> {
  const tokens = readThemeTokens();
  const resolved = resolveCssVars(rawOption, tokens) as Record<string, unknown>;
  const rawGrid = (resolved.grid && typeof resolved.grid === 'object' ? resolved.grid : {}) as Record<string, unknown>;
  const rawYAxis = (resolved.yAxis && typeof resolved.yAxis === 'object' ? resolved.yAxis : {}) as Record<string, unknown>;
  const rawTooltip = (resolved.tooltip && typeof resolved.tooltip === 'object' ? resolved.tooltip : {}) as Record<string, unknown>;
  const hasLegend = Boolean(resolved.legend);
  const hasYName = Boolean(rawYAxis.name);
  const minTop = hasYName ? 32 : hasLegend ? 26 : 12;
  const reduceMotion = document.documentElement.dataset.reduceMotion === 'true';

  const seriesRaw = Array.isArray(resolved.series) ? resolved.series : [];
  const smoothedSeries = seriesRaw.map((entry) => {
    if (!entry || typeof entry !== 'object') return entry;
    const item = entry as Record<string, unknown>;
    if (item.type === 'line' && item.smooth === undefined) {
      return { ...item, smooth: 0.18 };
    }
    return item;
  });

  return {
    ...resolved,
    animation: !reduceMotion,
    animationDuration: reduceMotion ? 0 : 180,
    animationDurationUpdate: reduceMotion ? 0 : 220,
    animationEasingUpdate: 'linear',
    grid: {
      ...rawGrid,
      containLabel: rawGrid.containLabel ?? true,
      left: typeof rawGrid.left === 'number' && rawGrid.left > 16 ? 8 : (rawGrid.left ?? 8),
      top: typeof rawGrid.top !== 'number' || rawGrid.top < minTop ? minTop : rawGrid.top,
    },
    tooltip: {
      axisPointer: { type: 'line', lineStyle: { color: tokens['--line'], type: 'dashed' } },
      padding: [6, 10],
      extraCssText: 'box-shadow: var(--shadow-pop); border-radius: 6px;',
      ...rawTooltip,
    },
    series: smoothedSeries,
    textStyle: { color: tokens['--ink-muted'], fontFamily: 'inherit', ...(resolved.textStyle as object) },
  };
}

export function EChart({ option, height = 200, className, style, onInit }: EChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);
  const optionRef = useRef<EChartOption>(option);
  optionRef.current = option;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const instance = echarts.init(container, undefined, { renderer: 'canvas' });
    instanceRef.current = instance;
    onInit?.(instance);

    const applyOption = (rawOption: EChartOption) => {
      instance.setOption(buildMergedOption(rawOption), { notMerge: false, lazyUpdate: true });
    };

    applyOption(optionRef.current);

    const resizeObserver = new ResizeObserver(() => {
      instance.resize();
    });
    resizeObserver.observe(container);

    // Re-resolve CSS variables when the user switches Light <-> Dark theme.
    const themeObserver = new MutationObserver(() => {
      applyOption(optionRef.current);
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });

    return () => {
      themeObserver.disconnect();
      resizeObserver.disconnect();
      instance.dispose();
      instanceRef.current = null;
    };
  }, [onInit]);

  useEffect(() => {
    const instance = instanceRef.current;
    if (!instance) return;
    instance.setOption(buildMergedOption(option), { notMerge: false, lazyUpdate: true });
  }, [option]);

  return (
    <div
      ref={containerRef}
      className={clsx('w-full', className)}
      style={{ height, ...style }}
      role="img"
      aria-label="Chart"
    />
  );
}
