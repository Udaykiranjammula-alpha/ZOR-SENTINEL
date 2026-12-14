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

function readThemeColors() {
  const styles = getComputedStyle(document.documentElement);
  return {
    text: styles.getPropertyValue('--ink-muted').trim() || '#86868B',
    grid: styles.getPropertyValue('--line').trim() || '#E5E5EA',
    tooltipBg: styles.getPropertyValue('--surface').trim() || '#FFFFFF',
    tooltipText: styles.getPropertyValue('--ink').trim() || '#1D1D1F',
    accent: styles.getPropertyValue('--accent').trim() || '#007AFF',
  };
}

export function EChart({ option, height = 200, className, style, onInit }: EChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const instance = echarts.init(container, undefined, { renderer: 'canvas' });
    instanceRef.current = instance;
    onInit?.(instance);

    const resizeObserver = new ResizeObserver(() => {
      instance.resize();
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      instance.dispose();
      instanceRef.current = null;
    };
  }, [onInit]);

  useEffect(() => {
    const instance = instanceRef.current;
    if (!instance) return;
    const theme = readThemeColors();
    const merged = {
      ...option,
      textStyle: { color: theme.text, fontFamily: 'inherit', ...(option.textStyle as object) },
    };
    instance.setOption(merged, { notMerge: false, lazyUpdate: true });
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
