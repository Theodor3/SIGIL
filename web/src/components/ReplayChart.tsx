import { useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import './ReplayChart.css';

type Trace = { name: string; values: number[] };
type Kind = 'series' | 'events' | 'comparison';
type PlotProps = {
  series: Trace[];
  dates: string[];
  unit: string;
  domain?: [number, number];
  description: string;
  kind?: Kind;
};

const colors = ['#bade8f', '#7fcbeb', '#edb975', '#bda5fc'];
const dashes = [undefined, '8 4', '2 4', '11 4 2 4'];
const key = {
  series: 'Lines · observations in order',
  events: 'Dots · one group per event',
  comparison: 'Bars · one group per comparison',
};
const ordinary = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const small = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 });
const number = (n: number) => (Math.abs(n) < 0.01 ? small : ordinary).format(n);

// Positions are ordinal so irregular meetings never imply an elapsed-day scale.
export function plotScale(values: number[], kind: Kind, domain?: [number, number]) {
  if (!values.length || values.some(v => !Number.isFinite(v))) return null;
  const low = values.reduce((a, b) => Math.min(a, b));
  const high = values.reduce((a, b) => Math.max(a, b));
  if (domain) {
    if (!domain.every(Number.isFinite) || domain[0] >= domain[1] || low < domain[0] || high > domain[1]) return null;
    const min = kind === 'series' ? domain[0] : Math.min(0, domain[0]);
    const max = kind === 'series' ? domain[1] : Math.max(0, domain[1]);
    return { min, max, ticks: [0, 1, 2, 3, 4].map(i => min + (max - min) * i / 4) };
  }
  const desired = (Math.max(0, high) - Math.min(0, low)) / 4 || 1;
  const power = 10 ** Math.floor(Math.log10(desired));
  const step = ([1, 2, 2.5, 5, 10].find(n => n * power >= desired) ?? 10) * power;
  const first = Math.floor(Math.min(0, low) / step);
  const last = high === 0 && low === 0 ? 1 : Math.ceil(Math.max(0, high) / step);
  if (!Number.isFinite(last - first)) return null;
  return { min: first * step, max: last * step,
    ticks: Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step) };
}

function Dot({ x, y, size, index }: { x: number; y: number; size: number; index: number }) {
  const fill = colors[index];
  if (index === 0) return <circle cx={x} cy={y} r={size} fill={fill} />;
  if (index === 1) return <rect x={x - size} y={y - size} width={2 * size} height={2 * size} fill={fill} />;
  const edges = index === 2 ? [[0, -1.25], [1.2, 0], [0, 1.25], [-1.2, 0]] : [[0, -1.3], [1.2, 1], [-1.2, 1]];
  return <polygon points={edges.map(([dx, dy]) => (x + dx * size) + ',' + (y + dy * size)).join(' ')} fill={fill} />;
}

export default function Plot({ series, dates, unit, domain, description, kind = 'series' }: PlotProps) {
  const [pos, set] = useState<number | null>(null);
  const [width, resize] = useState(760);
  const host = useRef<HTMLElement>(null);
  const caption = useId();
  useEffect(() => {
    if (!host.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) resize(Math.max(200, Math.floor(entry.contentRect.width)));
    });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);

  const count = dates.length;
  const scale = plotScale(series.flatMap(s => s.values), kind, domain);
  if (!scale || !count || series.length > colors.length ||
      series.some(s => s.values.length !== count) || dates.some(d => !d)) {
    return <figure className="rp-plot replay-chart" ref={host}>
      <figcaption>{description}</figcaption>
      <p role="status">Chart unavailable. Check the date labels, scale and values in every series.</p>
    </figure>;
  }
  const i = Math.min(pos ?? count - 1, count - 1);
  const discrete = kind !== 'series';
  const left = Math.max(32, ...scale.ticks.map(t => (number(t) + unit).length * 7 + 14));
  const right = width - 10;
  const top = 10;
  const bottom = Math.round(Math.min(264, Math.max(163, width * 0.3)));
  const step = (right - left) / Math.max(1, discrete ? count : count - 1);
  const x = (k: number) => count === 1 ? (left + right) / 2 : left + step * (k + (discrete ? 0.5 : 0));
  const y = (v: number) => bottom - (bottom - top) * (v - scale.min) / (scale.max - scale.min);
  const slot = Math.min(30, 0.82 * step / series.length);
  const offset = (j: number) => discrete ? slot * (j - (series.length - 1) / 2) : 0;
  const labelSpace = Math.max(...dates.map(d => d.length)) * 7;
  const mid = Math.floor((count - 1) / 2);
  const labels = count === 1 ? [0] : x(count - 1) - x(0) < labelSpace * 2.1 ? []
    : x(mid) - x(0) > labelSpace * 1.6 ? [0, mid, count - 1] : [0, count - 1];
  const inspect = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width > 0) {
      const cursor = (event.clientX - box.left) * width / box.width;
      set(Math.max(0, Math.min(count - 1, Math.round((cursor - x(0)) / step))));
    }
  };
  const reading = dates[i] + ' ' + series.map(s => s.name + ' ' + number(s.values[i]) + unit).join(', ');

  return <figure ref={host} className="rp-plot replay-chart" data-kind={kind}>
    <figcaption id={caption}>{description}</figcaption>
    <div className="rc-meta"><span>{key[kind]} · evenly spaced</span><b>{dates[i]}</b></div>
    <div className="rp-legend">
      {series.map((s, j) => <span key={s.name} style={{ color: colors[j] }}>
        <svg aria-hidden="true" className="rc-symbol" viewBox="0 0 26 12">
          {kind === 'series' && <path d="M0 6 H26" stroke={colors[j]} strokeDasharray={dashes[j]} strokeWidth="2" />}
          {kind === 'comparison' ? <rect x="9" y="1" width="8" height="10" fill={colors[j]} />
            : <Dot index={j} x={13} y={6} size={3.4} />}
        </svg>
        {s.name} <strong>{number(s.values[i])}{unit}</strong>
      </span>)}
    </div>
    <svg className="rc-plot" viewBox={'0 0 ' + width + ' ' + (bottom + 28)} role="img"
      aria-label={description + '. ' + key[kind] + '. ' + dates[0] + ' to ' + dates[count - 1]}
      onPointerDown={inspect} onPointerMove={inspect}>
      {scale.ticks.map(v => <g key={v}>
        <path d={'M' + left + ' ' + y(v) + ' H' + right} stroke="#35483e" />
        <text x={left - 8} y={y(v) + 4} textAnchor="end">{number(v)}{unit}</text>
      </g>)}
      {scale.min <= 0 && scale.max >= 0 &&
        <path className="rc-zero" d={'M' + left + ' ' + y(0) + ' H' + right} stroke="#8fa99c" />}
      {discrete
        ? <rect x={x(i) - step / 2} y={top} width={step} height={bottom - top} fill="#d9ebd6" opacity=".1" />
        : <path stroke="#e1ecde" strokeDasharray="2 4" d={'M' + x(i) + ' ' + top + ' V' + bottom} />}
      {series.map((s, j) => <g key={s.name}>
        {kind === 'series' && <polyline fill="none" stroke={colors[j]} strokeWidth={j === 0 ? 2.2 : 1.8}
          strokeDasharray={dashes[j]} strokeLinejoin="round"
          points={s.values.map((v, k) => x(k) + ',' + y(v)).join(' ')} />}
        {s.values.map((v, k) => {
          const cx = x(k) + offset(j);
          if (kind === 'comparison') return v === 0
            ? <circle key={k} cx={cx} cy={y(0)} r={Math.min(2, slot / 2)} fill={colors[j]} />
            : <rect key={k} className="rc-bar" x={cx - slot * 0.41} width={slot * 0.82}
              y={Math.min(y(v), y(0))} height={Math.abs(y(v) - y(0))} fill={colors[j]} />;
          if (kind === 'series' && count > 24 && k !== i) return null;
          const size = kind === 'events' ? Math.min(k === i ? 4.8 : 3.4, slot * 0.43) : k === i ? 4.4 : 2.5;
          return <g key={k}>
            {kind === 'events' && <line className="rc-stem" x1={cx} x2={cx} y1={y(0)} y2={y(v)}
              stroke={colors[j]} strokeWidth={k === i ? 2 : 1.3} />}
            <Dot x={cx} y={y(v)} size={size} index={j} />
          </g>;
        })}
      </g>)}
      {labels.map(k => <text key={k} x={x(k)} y={bottom + 21}
        textAnchor={count === 1 ? 'middle' : k === 0 ? 'start' : k === count - 1 ? 'end' : 'middle'}>{dates[k]}</text>)}
    </svg>
    <div className="rc-control">
      <button type="button" aria-label="Previous observation" aria-describedby={caption} disabled={i === 0} onClick={() => set(i - 1)}>‹</button>
      <input type="range" min={0} max={count - 1} value={i} onChange={e => set(Number(e.target.value))}
        aria-label="Inspect date" aria-describedby={caption}
        aria-valuetext={reading} />
      <button type="button" aria-label="Next observation" aria-describedby={caption} disabled={i === count - 1} onClick={() => set(i + 1)}>›</button>
    </div>
  </figure>;
}
