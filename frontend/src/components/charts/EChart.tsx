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

export type TooltipValueFormatter = (value: number | null, dataIndex?: number) => string;

interface EChartProps {
  option: EChartOption;
  height?: number;
  className?: string;
  style?: CSSProperties;
  loading?: boolean;
  empty?: boolean;
  emptyTitle?: string;
  emptyDetail?: string;
  ariaLabel?: string;
  tooltipFormatter?: TooltipValueFormatter;
  onInit?: (instance: echarts.ECharts) => void;
}

type ThemeTokens = Record<string, string>;

function readThemeTokens(): ThemeTokens {
  const styles = getComputedStyle(document.documentElement);
  const pick = (name: string, fallback: string) => styles.getPropertyValue(name).trim() || fallback;
  return {
    '--canvas': pick('--canvas', '#F5F5F7'),
    '--surface': pick('--surface', '#FFFFFF'),
    '--raised': pick('--raised', '#FFFFFF'),
    '--inset': pick('--inset', '#EBEBED'),
    '--line': pick('--line', '#E5E5EA'),
    '--line-strong': pick('--line-strong', '#D6D6DB'),
    '--ink': pick('--ink', '#1D1D1F'),
    '--ink-muted': pick('--ink-muted', '#5C5C61'),
    '--ink-faint': pick('--ink-faint', '#6E6E73'),
    '--accent': pick('--accent', '#007AFF'),
    '--series-1': pick('--series-1', '#3B6E9F'),
    '--series-2': pick('--series-2', '#C07A2C'),
    '--series-3': pick('--series-3', '#4F8A6B'),
    '--series-4': pick('--series-4', '#8A8F98'),
    '--ok': pick('--ok', '#2E9E4F'),
    '--warn': pick('--warn', '#B26A00'),
    '--bad': pick('--bad', '#D93A3A'),
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function resolveCssVarToken(name: string, tokens: ThemeTokens, fallback?: string): string {
  const fromTokens = tokens[name];
  if (fromTokens) return fromTokens;
  const fromDom = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (fromDom) return fromDom;
  return fallback?.trim() || `var(${name})`;
}

function resolveCssVars(value: unknown, tokens: ThemeTokens): unknown {
  if (typeof value === 'string') {
    const exactMatch = /^var\(\s*(--[a-zA-Z0-9-]+)(?:\s*,\s*([^)]+))?\s*\)$/.exec(value.trim());
    if (exactMatch && exactMatch[1]) {
      return resolveCssVarToken(exactMatch[1], tokens, exactMatch[2]);
    }
    if (!value.includes('var(--')) return value;
    return value.replace(/var\(\s*(--[a-zA-Z0-9-]+)(?:\s*,\s*([^)]+))?\s*\)/g, (_full, name: string, fb?: string) =>
      resolveCssVarToken(name, tokens, fb),
    );
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveCssVars(item, tokens));
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = resolveCssVars(v, tokens);
    }
    return out;
  }
  return value;
}

function parseColorToRgba(color: string): { r: number; g: number; b: number; a: number } | null {
  const trimmed = color.trim();
  const hex6 = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
  if (hex6 && hex6[1]) {
    const n = Number.parseInt(hex6[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const hex3 = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (hex3 && hex3[1]) {
    const parts = hex3[1].split('').map((ch) => Number.parseInt(ch + ch, 16));
    return { r: parts[0] ?? 0, g: parts[1] ?? 0, b: parts[2] ?? 0, a: 1 };
  }
  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(trimmed);
  if (rgbMatch) {
    return {
      r: Math.min(255, Math.max(0, Number(rgbMatch[1]))),
      g: Math.min(255, Math.max(0, Number(rgbMatch[2]))),
      b: Math.min(255, Math.max(0, Number(rgbMatch[3]))),
      a: rgbMatch[4] !== undefined ? Math.min(1, Math.max(0, Number(rgbMatch[4]))) : 1,
    };
  }
  return null;
}

/** Build a vertical top-to-bottom linear area gradient for ECharts line fills. */
export function areaGradient(
  color: string,
  topOpacity = 0.18,
  bottomOpacity = 0.01,
): echarts.graphic.LinearGradient | string {
  const resolved = color.trim().startsWith('var(') ? String(resolveCssVars(color, readThemeTokens())) : color;
  const rgba = parseColorToRgba(resolved);
  if (!rgba) return resolved;
  const topAlpha = Number((rgba.a * topOpacity).toFixed(3));
  const bottomAlpha = Number((rgba.a * bottomOpacity).toFixed(3));
  return new echarts.graphic.LinearGradient(0, 0, 0, 1, [
    { offset: 0, color: `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, ${topAlpha})` },
    { offset: 1, color: `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, ${bottomAlpha})` },
  ]);
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractNumericValue(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (Array.isArray(raw)) {
    const candidate = raw.length >= 2 ? raw[1] : raw[0];
    return typeof candidate === 'number' && Number.isFinite(candidate) ? candidate : null;
  }
  if (raw !== null && typeof raw === 'object' && 'value' in raw) {
    return extractNumericValue((raw as { value: unknown }).value);
  }
  return null;
}

function extractSeriesColor(color: unknown): string | null {
  if (typeof color === 'string') return color;
  if (color !== null && typeof color === 'object' && 'colorStops' in color) {
    const stops = (color as { colorStops?: Array<{ color?: unknown }> }).colorStops;
    const firstColor = Array.isArray(stops) ? stops[0]?.color : undefined;
    if (typeof firstColor === 'string') return firstColor;
  }
  return null;
}

function formatDefaultNumber(value: number): string {
  if (Number.isInteger(value)) return value.toLocaleString('en-US');
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/**
 * Create a clean HTML tooltip formatter with Apple-like alignment, tabular numerals,
 * series color markers, and honest `—` rendering for missing (`null`) readings.
 */
export function tooltipFormatter(
  formatValue?: TooltipValueFormatter,
  tokens?: Partial<ThemeTokens>,
): (params: unknown) => string {
  return (params: unknown) => {
    const list = Array.isArray(params) ? params : params ? [params] : [];
    if (list.length === 0) return '';

    const ink = tokens?.['--ink'] ?? 'var(--ink)';
    const inkMuted = tokens?.['--ink-muted'] ?? 'var(--ink-muted)';

    const first = list[0] as Record<string, unknown>;
    const headerRaw = first?.axisValueLabel ?? first?.name ?? '';
    const header = String(headerRaw ?? '').trim();
    const firstSeriesName = String(first?.seriesName ?? '').trim();

    const rows = list
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return '';
        const item = entry as Record<string, unknown>;
        const seriesName = String(item.seriesName ?? '').trim();
        const dataIndex = typeof item.dataIndex === 'number' ? item.dataIndex : undefined;
        const num = extractNumericValue(item.value);
        const formatted =
          num === null
            ? '—'
            : formatValue
              ? formatValue(num, dataIndex)
              : formatDefaultNumber(num);

        const color = extractSeriesColor(item.color) ?? tokens?.['--series-1'] ?? 'var(--series-1)';
        const dot = `<span style="display:inline-block;width:6px;height:6px;border-radius:9999px;background:${escapeHtml(color)};flex-shrink:0;"></span>`;
        const label = seriesName
          ? `<span style="display:inline-flex;align-items:center;gap:6px;color:${escapeHtml(inkMuted)};min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${dot}<span>${escapeHtml(seriesName)}</span></span>`
          : dot;
        const val = `<span style="font-variant-numeric:tabular-nums;font-feature-settings:'tnum' 1;font-weight:600;color:${escapeHtml(ink)};white-space:nowrap;">${escapeHtml(formatted)}</span>`;

        return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;line-height:1.45;">${label}${val}</div>`;
      })
      .filter(Boolean)
      .join('');

    if (!rows) return '';

    const showHeader = header.length > 0 && !(list.length === 1 && header === firstSeriesName);
    const headerHtml = showHeader
      ? `<div style="font-size:10px;font-weight:500;color:${escapeHtml(inkMuted)};margin-bottom:4px;font-variant-numeric:tabular-nums;font-feature-settings:'tnum' 1;">${escapeHtml(header)}</div>`
      : '';

    return `<div style="min-width:108px;font-size:11px;">${headerHtml}<div style="display:flex;flex-direction:column;gap:2px;">${rows}</div></div>`;
  };
}

function normalizeSeries(seriesRaw: unknown[], tokens: ThemeTokens): unknown[] {
  return seriesRaw.map((entry) => {
    if (!isPlainObject(entry)) return entry;

    const lineStyle = isPlainObject(entry.lineStyle) ? entry.lineStyle : null;
    const itemStyle = isPlainObject(entry.itemStyle) ? entry.itemStyle : null;
    const lineColor = typeof lineStyle?.color === 'string' ? lineStyle.color : null;

    let next: Record<string, unknown> = entry;

    if (entry.type === 'line' && entry.smooth === undefined) {
      next = { ...next, smooth: 0.18 };
    }

    if (lineColor && (!itemStyle || itemStyle.color === undefined)) {
      next = {
        ...next,
        itemStyle: {
          ...(itemStyle ?? {}),
          color: lineColor,
        },
      };
    }

    if (entry.type === 'line' && isPlainObject(entry.areaStyle)) {
      const rawArea = entry.areaStyle;
      const hasCustomNonStringColor = rawArea.color !== undefined && typeof rawArea.color !== 'string';
      if (!hasCustomNonStringColor) {
        const areaOpacity = typeof rawArea.opacity === 'number' ? rawArea.opacity : 0.16;
        const areaColor = typeof rawArea.color === 'string' ? rawArea.color : lineColor;

        if (areaColor && rawArea.gradient !== false && areaOpacity > 0) {
          const topAlpha = Math.min(0.24, Math.max(areaOpacity, areaOpacity * 1.8));
          const bottomAlpha = Math.min(0.02, Math.max(0.006, areaOpacity * 0.12));
          const grad = areaGradient(areaColor, topAlpha, bottomAlpha);
          if (typeof grad !== 'string') {
            const { gradient: _ignored, ...restArea } = rawArea;
            void _ignored;
            next = {
              ...next,
              areaStyle: {
                ...restArea,
                color: grad,
                opacity: 1,
              },
            };
          }
        } else if (!areaColor && rawArea.gradient !== false) {
          next = {
            ...next,
            areaStyle: {
              ...rawArea,
              color: areaGradient(tokens['--series-1'] ?? '#3B6E9F'),
              opacity: 1,
            },
          };
        }
      }
    }

    return next;
  });
}

function hasYAxisName(yAxis: unknown): boolean {
  if (Array.isArray(yAxis)) {
    return yAxis.some((axis) => isPlainObject(axis) && Boolean(axis.name));
  }
  return isPlainObject(yAxis) && Boolean(yAxis.name);
}

function normalizeXAxis(xAxis: unknown): unknown {
  const applyAxis = (axis: unknown): unknown => {
    if (!isPlainObject(axis)) return axis;
    const rawLabel = isPlainObject(axis.axisLabel) ? axis.axisLabel : {};
    return {
      ...axis,
      axisLabel: {
        hideOverlap: true,
        ...rawLabel,
      },
    };
  };
  if (Array.isArray(xAxis)) return xAxis.map(applyAxis);
  return applyAxis(xAxis);
}

function isReduceMotionPreferred(): boolean {
  if (document.documentElement.dataset.reduceMotion === 'true') return true;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  return false;
}

function buildMergedOption(
  rawOption: EChartOption,
  propTooltipFormatter?: TooltipValueFormatter,
): Record<string, unknown> {
  const tokens = readThemeTokens();
  const resolved = resolveCssVars(rawOption, tokens) as Record<string, unknown>;
  const rawGrid = isPlainObject(resolved.grid) ? resolved.grid : {};
  const rawTooltip = isPlainObject(resolved.tooltip) ? resolved.tooltip : {};
  const rawTooltipTextStyle = isPlainObject(rawTooltip.textStyle) ? rawTooltip.textStyle : {};
  const rawAxisPointer = isPlainObject(rawTooltip.axisPointer) ? rawTooltip.axisPointer : {};
  const rawAxisPointerLineStyle = isPlainObject(rawAxisPointer.lineStyle) ? rawAxisPointer.lineStyle : {};
  const rawLegend = isPlainObject(resolved.legend) ? resolved.legend : null;

  const hasLegend = Boolean(resolved.legend) && rawLegend?.show !== false;
  const hasYName = hasYAxisName(resolved.yAxis);
  const minTop = hasYName ? 32 : hasLegend ? 26 : 12;

  const reduceMotion = isReduceMotionPreferred();
  const animation = rawOption.animation === false ? false : !reduceMotion;
  const isDark = document.documentElement.classList.contains('dark');

  const seriesRaw = Array.isArray(resolved.series) ? resolved.series : [];
  const normalizedSeries = normalizeSeries(seriesRaw, tokens);

  const rawValueFormatter =
    typeof rawTooltip.valueFormatter === 'function'
      ? (rawTooltip.valueFormatter as TooltipValueFormatter)
      : propTooltipFormatter;

  const extraCssParts = [
    'box-shadow: var(--shadow-pop)',
    'font-variant-numeric: tabular-nums',
    "font-feature-settings: 'tnum' 1",
    typeof rawTooltip.extraCssText === 'string' ? rawTooltip.extraCssText : '',
  ].filter(Boolean);

  return {
    ...resolved,
    ...(resolved.xAxis !== undefined ? { xAxis: normalizeXAxis(resolved.xAxis) } : {}),
    animation,
    animationDuration: animation
      ? typeof resolved.animationDuration === 'number'
        ? resolved.animationDuration
        : 180
      : 0,
    animationDurationUpdate: animation
      ? typeof resolved.animationDurationUpdate === 'number'
        ? resolved.animationDurationUpdate
        : 220
      : 0,
    animationEasingUpdate: resolved.animationEasingUpdate ?? 'linear',
    grid: {
      ...rawGrid,
      containLabel: rawGrid.containLabel ?? true,
      left: rawGrid.left ?? 8,
      right: rawGrid.right ?? 12,
      bottom: rawGrid.bottom ?? 20,
      top: typeof rawGrid.top !== 'number' || rawGrid.top < minTop ? minTop : rawGrid.top,
    },
    tooltip: {
      trigger: 'axis',
      confine: true,
      backgroundColor: tokens['--raised'],
      borderColor: tokens['--line'],
      borderWidth: 1,
      borderRadius: 6,
      shadowBlur: 12,
      shadowColor: isDark ? 'rgba(0, 0, 0, 0.4)' : 'rgba(0, 0, 0, 0.12)',
      shadowOffsetX: 0,
      shadowOffsetY: 4,
      padding: [7, 10],
      ...rawTooltip,
      textStyle: {
        color: tokens['--ink'],
        fontSize: 11,
        fontFamily: 'inherit',
        ...rawTooltipTextStyle,
      },
      extraCssText: extraCssParts.join('; '),
      axisPointer: {
        type: 'line',
        ...rawAxisPointer,
        lineStyle: {
          color: tokens['--ink-faint'],
          width: 1,
          type: 'dashed',
          ...rawAxisPointerLineStyle,
        },
      },
      ...(rawTooltip.formatter === undefined
        ? { formatter: tooltipFormatter(rawValueFormatter, tokens) }
        : {}),
    },
    series: normalizedSeries,
    textStyle: {
      color: tokens['--ink-muted'],
      fontFamily: 'inherit',
      ...(isPlainObject(resolved.textStyle) ? resolved.textStyle : {}),
    },
  };
}

function getSeriesSignature(option: EChartOption): string {
  const series = Array.isArray(option.series) ? option.series : [];
  return series
    .map((entry) =>
      isPlainObject(entry) ? `${String(entry.type ?? '')}:${String(entry.name ?? '')}` : '',
    )
    .join('|');
}

export function EChart({
  option,
  height = 200,
  className,
  style,
  loading = false,
  empty = false,
  emptyTitle = 'No data available',
  emptyDetail,
  ariaLabel = 'Chart',
  tooltipFormatter: propTooltipFormatter,
  onInit,
}: EChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);
  const optionRef = useRef<EChartOption>(option);
  const tooltipFormatterRef = useRef<TooltipValueFormatter | undefined>(propTooltipFormatter);
  const onInitRef = useRef<EChartProps['onInit']>(onInit);
  const prevSeriesSignatureRef = useRef<string>(getSeriesSignature(option));
  const appliedRef = useRef<{ option: EChartOption; formatter: TooltipValueFormatter | undefined } | null>(null);

  optionRef.current = option;
  tooltipFormatterRef.current = propTooltipFormatter;
  onInitRef.current = onInit;

  const active = !loading && !empty;

  useEffect(() => {
    if (!active) {
      appliedRef.current = null;
      return;
    }
    const container = containerRef.current;
    if (!container) return;

    const instance = echarts.init(container, undefined, { renderer: 'canvas' });
    instanceRef.current = instance;
    onInitRef.current?.(instance);

    let lastWidth = container.clientWidth;
    let lastHeight = container.clientHeight;
    let rafId: number | null = null;

    const applyOption = (rawOption: EChartOption) => {
      if (instance.isDisposed()) return;
      const signature = getSeriesSignature(rawOption);
      const seriesChanged = signature !== prevSeriesSignatureRef.current;
      prevSeriesSignatureRef.current = signature;
      appliedRef.current = { option: rawOption, formatter: tooltipFormatterRef.current };
      instance.setOption(
        buildMergedOption(rawOption, tooltipFormatterRef.current),
        seriesChanged
          ? { notMerge: false, replaceMerge: ['series'], lazyUpdate: true }
          : { notMerge: false, lazyUpdate: true },
      );
    };

    applyOption(optionRef.current);

    const scheduleResize = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (instance.isDisposed()) return;
        const width = container.clientWidth;
        const nextHeight = container.clientHeight;
        if (width <= 0 || nextHeight <= 0) return;
        if (width === lastWidth && nextHeight === lastHeight) return;
        lastWidth = width;
        lastHeight = nextHeight;
        instance.resize({ width, height: nextHeight, animation: { duration: 0 } });
      });
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleResize) : null;
    resizeObserver?.observe(container);

    const handleThemeOrMotionChange = () => {
      applyOption(optionRef.current);
    };

    // Re-resolve CSS tokens and motion state when Light/Dark theme or reduce-motion toggles.
    const themeObserver = new MutationObserver(handleThemeOrMotionChange);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-reduce-motion'],
    });

    const motionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    motionQuery?.addEventListener('change', handleThemeOrMotionChange);

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      motionQuery?.removeEventListener('change', handleThemeOrMotionChange);
      themeObserver.disconnect();
      resizeObserver?.disconnect();
      instance.dispose();
      instanceRef.current = null;
      appliedRef.current = null;
    };
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const instance = instanceRef.current;
    if (!instance || instance.isDisposed()) return;
    if (
      appliedRef.current &&
      appliedRef.current.option === option &&
      appliedRef.current.formatter === propTooltipFormatter
    ) {
      return;
    }
    const signature = getSeriesSignature(option);
    const seriesChanged = signature !== prevSeriesSignatureRef.current;
    prevSeriesSignatureRef.current = signature;
    appliedRef.current = { option, formatter: propTooltipFormatter };
    instance.setOption(
      buildMergedOption(option, propTooltipFormatter),
      seriesChanged
        ? { notMerge: false, replaceMerge: ['series'], lazyUpdate: true }
        : { notMerge: false, lazyUpdate: true },
    );
  }, [active, option, propTooltipFormatter]);

  if (loading) {
    return (
      <div
        className={clsx('skeleton w-full rounded-control', className)}
        style={{ height, ...style }}
        role="status"
        aria-label={ariaLabel}
        aria-busy="true"
      />
    );
  }

  if (empty) {
    return (
      <div
        className={clsx(
          'flex w-full items-center justify-center rounded-control border border-dashed border-line bg-inset px-4 text-center',
          className,
        )}
        style={{ height, ...style }}
        role="img"
        aria-label={emptyTitle}
      >
        <div className="space-y-1">
          <p className="text-xs font-medium text-ink-muted">{emptyTitle}</p>
          {emptyDetail && <p className="text-[11px] text-ink-faint">{emptyDetail}</p>}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={clsx('w-full', className)}
      style={{ height, ...style }}
      role="img"
      aria-label={ariaLabel}
    />
  );
}
