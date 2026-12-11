import { useEffect, useRef, useState } from 'react';
import type { ProgressHistoryPoint } from '../../api/acompanhamentoComercial';
import { isValidReportDate } from '../../../../shared/modules/report-date.js';
import { clampPct, fmtDate, fmtPct, fmtShortDate } from './projectDetailModel';

type HistoryChartFormat = {
  /** Topo da escala; os valores acima dele são cortados. */
  max: number;
  /** Nome da série no tooltip e nos rótulos acessíveis. */
  seriesLabel: string;
  formatValue: (value: number) => string;
  formatTick: (value: number) => string;
  tipWidth: number;
  axisWidth: number;
};

const PROGRESS_FORMAT: HistoryChartFormat = {
  max: 100, seriesLabel: 'Avanço', formatValue: fmtPct, formatTick: String, tipWidth: 138, axisWidth: 30
};

function normalizeHistory(points: ProgressHistoryPoint[] | undefined, max: number) {
  return (points ?? [])
    .filter(point => isValidReportDate(point.date))
    .map(point => {
      const time = new Date(point.date).getTime();
      const progressPct = Number(point.progressPct);
      return Number.isFinite(time) && Number.isFinite(progressPct)
        ? { ...point, time, progressPct: clampPct(progressPct, max) }
        : null;
    })
    .filter((point): point is ProgressHistoryPoint & { time: number } => point !== null)
    .sort((a, b) => a.time - b.time);
}

export function ProgressHistoryChart({ points, height = 144, format = PROGRESS_FORMAT }: {
  points?: ProgressHistoryPoint[]; height?: number; format?: HistoryChartFormat;
}) {
  const { max, seriesLabel, formatValue, formatTick, tipWidth } = format;
  const history = normalizeHistory(points, max);
  const [activePoint, setActivePoint] = useState<(ProgressHistoryPoint & { time: number; x: number; y: number }) | null>(null);
  const [chartWidth, setChartWidth] = useState(280);
  const chartRef = useRef<SVGSVGElement>(null);
  const hasHistory = history.length > 0;

  useEffect(() => {
    if (!hasHistory) return;
    const chart = chartRef.current;
    if (!chart) return;

    const updateWidth = (measuredWidth: number) => {
      const nextWidth = Math.max(1, Math.round(measuredWidth));
      setChartWidth(currentWidth => currentWidth === nextWidth ? currentWidth : nextWidth);
    };
    updateWidth(chart.getBoundingClientRect().width);

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(entries => {
      const entry = entries[0];
      if (entry) updateWidth(entry.contentRect.width);
    });
    observer.observe(chart);
    return () => observer.disconnect();
  }, [hasHistory]);

  const latest = history[history.length - 1];
  if (history.length === 0) {
    return (
      <div className="acp-detail-history empty" data-acp-progress-history-chart>
        <div className="acp-detail-history-head">
          <span>Histórico semanal</span>
          <strong>Sem histórico</strong>
        </div>
      </div>
    );
  }

  const width = chartWidth;
  const pad = { top: 10, right: 10, bottom: 22, left: format.axisWidth };
  const plotWidth = Math.max(1, width - pad.left - pad.right);
  const plotHeight = height - pad.top - pad.bottom;
  const maxBarWidth = Math.min(52, plotWidth / history.length * 0.52);
  const barInset = maxBarWidth / 2;
  const timeWidth = Math.max(0, plotWidth - maxBarWidth);
  const minTime = history[0].time;
  const maxTime = history[history.length - 1].time;
  const xFor = (time: number, index: number) => (
    minTime === maxTime
      ? pad.left + (history.length === 1 ? plotWidth / 2 : barInset + (timeWidth * index) / (history.length - 1))
      : pad.left + barInset + ((time - minTime) / (maxTime - minTime)) * timeWidth
  );
  const yFor = (value: number) => pad.top + (1 - clampPct(value, max) / max) * plotHeight;
  const plotted = history.map((point, index) => ({
    ...point,
    x: xFor(point.time, index),
    y: yFor(point.progressPct)
  }));
  const path = plotted.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' ');
  const tipHeight = 42;
  const tooltip = activePoint ? (() => {
    const above = activePoint.y > tipHeight + 12;
    const x = Math.max(2, Math.min(width - tipWidth - 2, activePoint.x - tipWidth / 2));
    const y = above ? activePoint.y - tipHeight - 9 : activePoint.y + 9;
    return {
      x,
      y,
      above,
      arrowX: activePoint.x - x,
      day: fmtDate(activePoint.date),
      amount: formatValue(activePoint.progressPct)
    };
  })() : null;
  const pointLabel = (point: ProgressHistoryPoint) => `Dia: ${fmtDate(point.date)} · ${seriesLabel}: ${formatValue(point.progressPct)}`;

  return (
    <div className="acp-detail-history" aria-label={`Histórico semanal de ${seriesLabel.toLowerCase()}`} data-acp-progress-history-chart>
      <div className="acp-detail-history-head">
        <span>Histórico semanal</span>
        <strong>{formatValue(latest.progressPct)}</strong>
      </div>
      <svg ref={chartRef} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${seriesLabel} de ${fmtShortDate(history[0].date)} até ${fmtShortDate(latest?.date)}`}>
        {[0, max / 2, max].map(value => (
          <g key={value}>
            <line
              className="acp-detail-history-grid"
              x1={pad.left}
              y1={yFor(value)}
              x2={width - pad.right}
              y2={yFor(value)}
            />
            <text className="acp-detail-history-y" x={pad.left - 6} y={yFor(value) + 3} textAnchor="end">
              {formatTick(value)}
            </text>
          </g>
        ))}
        <path className="acp-detail-history-line" d={path} />
        {plotted.map((point, index) => {
          // Grouped projects can have adjacent dates inside a much longer timeline.
          const before = index > 0 ? point.x - plotted[index - 1].x : Infinity;
          const after = index < plotted.length - 1 ? plotted[index + 1].x - point.x : Infinity;
          const barWidth = Math.min(maxBarWidth, Math.min(before, after) * 0.72);
          return (
            <g
              className="acp-detail-history-point"
              key={`${point.date}-${point.progressPct}`}
              tabIndex={0}
              aria-label={pointLabel(point)}
              onFocus={() => setActivePoint(point)}
              onBlur={() => setActivePoint(null)}
              onMouseEnter={() => setActivePoint(point)}
              onMouseLeave={() => setActivePoint(null)}
            >
              <rect className="acp-detail-history-bar" x={point.x - barWidth / 2} y={point.y} width={barWidth} height={Math.max(0, yFor(0) - point.y)} rx="5" />
              <circle className="acp-detail-history-dot-hit" cx={point.x} cy={point.y} r="8" />
              <circle className="acp-detail-history-dot" cx={point.x} cy={point.y} r="3.4" />
            </g>
          );
        })}
        <text className="acp-detail-history-x" x={pad.left} y={height - 4} textAnchor="start">
          {fmtShortDate(history[0].date)}
        </text>
        <text className="acp-detail-history-x" x={width - pad.right} y={height - 4} textAnchor="end">
          {fmtShortDate(latest?.date)}
        </text>
        {tooltip ? (
          <g className="acp-detail-history-tip" transform={`translate(${tooltip.x} ${tooltip.y})`}>
            <rect width={tipWidth} height={tipHeight} rx="6" />
            <path
              className="acp-detail-history-tip-arrow"
              d={tooltip.above
                ? `M ${tooltip.arrowX - 5} ${tipHeight - 1} L ${tooltip.arrowX} ${tipHeight + 5} L ${tooltip.arrowX + 5} ${tipHeight - 1} Z`
                : `M ${tooltip.arrowX - 5} 1 L ${tooltip.arrowX} -5 L ${tooltip.arrowX + 5} 1 Z`}
            />
            <text className="acp-detail-history-tip-date" x="10" y="15">{tooltip.day}</text>
            <text className="acp-detail-history-tip-label" x="10" y="32">{seriesLabel}</text>
            <text className="acp-detail-history-tip-value" x={tipWidth - 10} y="32" textAnchor="end">{tooltip.amount}</text>
          </g>
        ) : null}
      </svg>
    </div>
  );
}
