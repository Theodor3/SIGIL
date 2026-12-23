import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createChart, LineSeries, licenses } from './factor-charts/factor-chart.mjs';

type Point = { date: string; value: number; reference: number };
type Props = { points: readonly Point[]; name: string; benchmark: string };

const green = '#72e6c1';
const gold = '#f5bf7c';
const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

function timesFor(points: readonly Point[]) {
  const seconds: number[] = [];
  for (const point of points) {
    const ms = Date.parse(point.date + 'T00:00:00Z');
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== point.date ||
        !Number.isFinite(point.value) || !Number.isFinite(point.reference) ||
        (seconds.length && ms / 1000 <= seconds[seconds.length - 1])) return [];
    seconds.push(ms / 1000);
  }
  return seconds;
}

export default function FactorChart({ points, name, benchmark }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const fit = useRef<(() => void) | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const times = useMemo(() => timesFor(points), [points]);

  useLayoutEffect(() => {
    const container = host.current;
    setFailed(false);
    setCursor(null);
    if (!container || times.length < 2) return;
    let chart: ReturnType<typeof createChart> | undefined;
    try {
      const instance = chart = createChart(container, {
        autoSize: true,
        layout: {
          background: { type: 'solid', color: 'transparent' }, textColor: '#a8beb6',
          fontSize: 11, attributionLogo: true,
        },
        grid: { horzLines: { color: '#34473f' }, vertLines: { visible: false } },
        crosshair: { mode: 1 },
        timeScale: { borderColor: '#34473f', minBarSpacing: 0.05, lockVisibleTimeRangeOnResize: true },
        rightPriceScale: { borderVisible: false },
        handleScroll: { mouseWheel: false, vertTouchDrag: false },
        handleScale: { mouseWheel: false },
      });
      const common = { priceLineVisible: false, lastValueVisible: false };
      const reference = instance.addSeries(LineSeries, { ...common, color: gold, lineWidth: 2 });
      const primary = instance.addSeries(LineSeries, { ...common, color: green, lineWidth: 2 });
      reference.setData(points.map((p, i) => ({ time: times[i], value: p.reference })));
      primary.setData(points.map((p, i) => ({ time: times[i], value: p.value })));
      const index = new Map(times.map((t, i) => [t, i]));
      instance.subscribeCrosshairMove(({ time }) => setCursor(time == null ? null : index.get(time) ?? null));
      fit.current = () => instance.timeScale().fitContent();
      fit.current();
    } catch {
      setFailed(true);
    }
    return () => { fit.current = null; chart?.remove(); };
  }, [times, points]);

  if (times.length < 2) return <p role="status">A comparison needs two or more ordered dates with values for both series.</p>;
  const last = points.length - 1;
  const i = cursor === null ? last : Math.min(last, cursor);
  const row = points[i];
  return (
    <figure style={{ minWidth: 0, margin: 0, fontVariantNumeric: 'tabular-nums' }}>
      <figcaption style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', alignItems: 'center', fontSize: 13 }}>
        <time dateTime={row.date} style={{ color: '#d9e6df' }}>{row.date}</time>
        <span style={{ color: green, overflowWrap: 'anywhere' }}>{name} <strong>{format.format(row.value)}</strong></span>
        <span style={{ color: gold, overflowWrap: 'anywhere' }}>{benchmark} <strong>{format.format(row.reference)}</strong></span>
        <button type="button" style={{ marginLeft: 'auto', textDecoration: 'underline', fontSize: 12 }}
          onClick={() => { fit.current?.(); setCursor(null); }}>Reset view</button>
      </figcaption>
      <div ref={host} role="img" aria-label={name + ' and ' + benchmark + ' from ' + points[0].date + ' through ' + points[last].date}
        style={{ height: failed ? 0 : 'clamp(220px, 29vw, 320px)', marginTop: 10, overflow: 'hidden' }}/>
      {failed && <p role="status">Chart unavailable. The date slider still shows both values.</p>}
      <input type="range" min={0} max={last} value={i} onChange={e => setCursor(Number(e.currentTarget.value))}
        aria-label="Inspect comparison date" aria-valuetext={[row.date, name, format.format(row.value), benchmark, format.format(row.reference)].join(' ')}
        style={{ width: '100%', accentColor: green, display: 'block', margin: '8px 0' }}/>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 12px', color: '#a8beb6', fontSize: 11 }}>
        <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>TradingView Lightweight Charts™</a>
        <details style={{ padding: 0, minWidth: 0 }}>
          <summary style={{ cursor: 'pointer' }}>Chart licenses</summary>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 180, overflowY: 'auto' }}>{licenses}</pre>
        </details>
      </div>
    </figure>
  );
}
