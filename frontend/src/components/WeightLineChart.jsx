import { useEffect, useId, useRef, useState } from "react";
import { addDays } from "../utils/dateUtils";
import "../styles/goals.css";

const DAY_MS = 86400000;

function WeightLineChart({
  entries,
  compact = false,
  sampleWhenEmpty = true,
  emptyText = "Add two entries to see your own graph.",
  lineColor = "#d275ff",
  markerColor = "#c66bff",
  glowColor = "#c66bff",
}) {
  const chartId = useId().replace(/:/g, "");
  const chartEntries = entries.length > 0 ? entries : sampleWhenEmpty ? getSampleEntries() : [];
  const svgRef = useRef(null);
  const [size, setSize] = useState({ width: 720, height: compact ? 190 : 300 });
  const isEmpty = chartEntries.length === 0;

  // Draw at the real pixel size, so points and tooltips stay readable on a phone.
  useEffect(() => {
    if (isEmpty) {
      return;
    }

    const observer = new ResizeObserver(([{ contentRect }]) => {
      const width = Math.round(contentRect.width);
      const height = Math.round(contentRect.height);

      if (width > 0 && height > 0) {
        setSize((previous) =>
          previous.width === width && previous.height === height ? previous : { width, height }
        );
      }
    });
    observer.observe(svgRef.current);

    return () => observer.disconnect();
  }, [isEmpty]);

  if (isEmpty) {
    return (
      <div className={compact ? "weight-chart-wrap weight-chart-compact-wrap" : "weight-chart-wrap"}>
        <div className="weight-chart-empty-state">{emptyText}</div>
      </div>
    );
  }

  const values = chartEntries.map((entry) => Number(entry.weight_kg));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const { width: chartWidth, height: chartHeight } = size;
  const padding = { left: 14, right: 14, top: 22, bottom: 22 };
  const firstDate = chartEntries[0].logged_date;
  const lastDate = chartEntries[chartEntries.length - 1].logged_date;
  const totalDays = getDaysBetween(firstDate, lastDate);
  const innerWidth = chartWidth - padding.left - padding.right;
  const innerHeight = chartHeight - padding.top - padding.bottom;
  const pointList = values.map((value, index) => {
    // Entries sit where their date falls, so a long gap looks like a long gap.
    const xRatio = totalDays > 0 ? getDaysBetween(firstDate, chartEntries[index].logged_date) / totalDays : 0.5;
    const yRatio = (value - min) / range;
    const x = clamp(padding.left + xRatio * innerWidth, padding.left, chartWidth - padding.right);
    const y = clamp(
      padding.top + (1 - yRatio) * innerHeight,
      padding.top,
      chartHeight - padding.bottom
    );
    const tooltipX = clamp(x - 58, padding.left, chartWidth - padding.right - 116);
    const tooltipY = y < padding.top + 58 ? y + 18 : y - 58;

    return { x, y, tooltipX, tooltipY, value, entry: chartEntries[index] };
  });
  const points = pointList.map((point) => `${point.x},${point.y}`).join(" ");
  const gridLines = [padding.top, padding.top + innerHeight / 2, padding.top + innerHeight];
  const hasRealEntries = entries.length > 0;

  return (
    <div
      className={compact ? "weight-chart-wrap weight-chart-compact-wrap" : "weight-chart-wrap"}
      style={{
        "--weight-line-color": lineColor,
        "--weight-marker-color": markerColor,
        "--weight-marker-glow-color": glowColor,
      }}
    >
      {!hasRealEntries && sampleWhenEmpty && (
        <p className="weight-chart-empty-note">
          Sample trend shown. Add entries to see your own graph.
        </p>
      )}
      {!compact && (
        <div className="weight-chart-y-axis">
          <span>{formatNumber(max)} kg</span>
          <span>{formatNumber((max + min) / 2)} kg</span>
          <span>{formatNumber(min)} kg</span>
        </div>
      )}
      <svg
        ref={svgRef}
        className="weight-line-chart"
        role="group"
        viewBox={`0 0 ${chartWidth} ${chartHeight}`}
        preserveAspectRatio="xMidYMid meet"
        aria-label="Weight trend line graph"
        aria-describedby={`${chartId}-summary`}
      >
        <defs>
          <filter id={`${chartId}-marker-glow`} x="-80%" y="-80%" width="260%" height="260%">
            <feDropShadow dx="0" dy="0" stdDeviation="4" floodColor={glowColor} floodOpacity="0.75" />
          </filter>
          <clipPath id={`${chartId}-chart-clip`}>
            <rect
              x={padding.left}
              y={padding.top}
              width={innerWidth}
              height={innerHeight}
              rx="10"
            />
          </clipPath>
        </defs>
        <g className="chart-grid-lines">
          {gridLines.map((lineY) => (
            <line
              key={lineY}
              x1={padding.left}
              x2={chartWidth - padding.right}
              y1={lineY}
              y2={lineY}
            />
          ))}
        </g>
        <g clipPath={`url(#${chartId}-chart-clip)`}>
          {pointList.length > 1 && <polyline points={points} />}
        </g>
        <g className="weight-chart-markers">
          {pointList.map((point, index) => (
            <g
              className="weight-chart-marker"
              key={point.entry.id ?? index}
              tabIndex="0"
              style={{ "--marker-glow": `url(#${chartId}-marker-glow)` }}
            >
              <circle cx={point.x} cy={point.y} r={compact ? "5" : "7"} />
              <g className="weight-chart-tooltip" transform={`translate(${point.tooltipX} ${point.tooltipY})`}>
                <rect width="116" height="42" rx="12" />
                <text x="58" y="17">{formatNumber(point.value)} kg</text>
                <text x="58" y="32">{formatShortDate(point.entry.logged_date)}</text>
              </g>
              <title>{`${formatNumber(point.value)} kg on ${formatShortDate(point.entry.logged_date)}`}</title>
            </g>
          ))}
        </g>
      </svg>
      {!compact && (
        <div className="weight-chart-x-axis">
          {getAxisDates(firstDate, totalDays).map((date) => (
            <span key={date}>{formatShortDate(date)}</span>
          ))}
        </div>
      )}
      {hasRealEntries && (
        <p id={`${chartId}-summary`} className="goal-sr-only">{getSummary(chartEntries)}</p>
      )}
    </div>
  );
}

// Both dates are read as UTC midnight, so daylight-saving changes cannot shift a day.
function getDaysBetween(startDate, endDate) {
  return Math.round((Date.parse(endDate) - Date.parse(startDate)) / DAY_MS);
}

// Up to four evenly spaced dates, matching the evenly spaced labels below the chart.
function getAxisDates(firstDate, totalDays) {
  const gaps = Math.min(3, totalDays);
  return Array.from({ length: gaps + 1 }, (_, index) =>
    addDays(firstDate, gaps ? Math.round((totalDays * index) / gaps) : 0)
  );
}

// For screen readers, e.g. "78.4 kg on 25 Dec, down 1.6 kg since 28 Nov".
function getSummary(entries) {
  const first = entries[0];
  const last = entries[entries.length - 1];
  const latest = `${formatNumber(last.weight_kg)} kg on ${formatShortDate(last.logged_date)}`;

  if (entries.length === 1) {
    return `${latest}.`;
  }

  const change = Number(last.weight_kg) - Number(first.weight_kg);
  const trend = Math.abs(change) < 0.05
    ? "no change"
    : `${change > 0 ? "up" : "down"} ${formatNumber(Math.abs(change))} kg`;

  return `${latest}, ${trend} since ${formatShortDate(first.logged_date)}.`;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function getSampleEntries() {
  return [
    { logged_date: "2026-06-27", weight_kg: 71.1 },
    { logged_date: "2026-06-28", weight_kg: 71 },
    { logged_date: "2026-06-29", weight_kg: 70.6 },
    { logged_date: "2026-06-30", weight_kg: 70.2 },
    { logged_date: "2026-07-01", weight_kg: 70.5 },
    { logged_date: "2026-07-02", weight_kg: 70.3 },
  ];
}

function formatShortDate(dateString) {
  const date = new Date(`${dateString}T00:00:00`);
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function formatNumber(value) {
  if (value === null || value === undefined || value === "") {
    return "-";
  }

  return Number(value).toLocaleString(undefined, {
    maximumFractionDigits: 1,
  });
}

export default WeightLineChart;
