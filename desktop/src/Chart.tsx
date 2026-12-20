import { useEffect, useRef } from "react";
import * as echarts from "echarts";

export function Chart({
  option, height = 280, dark = false, onEvents,
}: {
  option: any;
  height?: number;
  dark?: boolean;
  onEvents?: Record<string, (params: any) => void>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const chart = echarts.init(ref.current, undefined, { renderer: "canvas" });
    chartRef.current = chart;
    const resize = new ResizeObserver(() => chart.resize());
    resize.observe(ref.current);
    return () => {
      resize.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, [dark]);

  useEffect(() => {
    if (!chartRef.current) return;
    chartRef.current.setOption(option, { notMerge: true });
    chartRef.current.off("click");
    if (onEvents?.click) chartRef.current.on("click", onEvents.click);
  }, [option, onEvents]);

  return <div ref={ref} style={{ height, width: "100%" }} />;
}

export function chartBase(dark = false) {
  return {
    textStyle: {
      fontFamily: '"Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif',
      color: dark ? "#94a3b8" : "#64748b",
      fontSize: 11,
    },
    tooltip: {
      backgroundColor: dark ? "#172033" : "#ffffff",
      borderColor: dark ? "#2d3a52" : "#e7eaf0",
      borderWidth: 1,
      textStyle: { color: dark ? "#e2e8f0" : "#1e293b", fontSize: 12 },
      extraCssText: "box-shadow:0 12px 30px rgba(15,23,42,.12);border-radius:10px;",
    },
    grid: { left: 8, right: 14, top: 24, bottom: 4, containLabel: true },
  };
}

export const palette = {
  blue: "#2563eb",
  sky: "#38bdf8",
  orange: "#f97316",
  amber: "#f59e0b",
  teal: "#0d9488",
  rose: "#e11d48",
  violet: "#7c3aed",
  slate: "#94a3b8",
  green: "#16a34a",
};
