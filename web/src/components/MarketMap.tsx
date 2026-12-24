import { useEffect, useRef, useState } from 'react';
import { formatSavedScore } from '../lib/savedScores';
import { toggleIdeaVote, type StockIdea } from '../lib/stockIdeas';
import {
  csv, initialFilters, marketRows, reading, savedCap, screen, sectorGroups, sectorOf, tone, treemap,
  type Filters, type Ranked,
} from '../lib/marketMap';
import './MarketMap.css';

type Tab = 'Sector map' | 'Ranking' | 'Equity returns' | 'ETF history';
const tabs: Tab[] = ['Sector map', 'Ranking', 'Equity returns', 'ETF history'];
export const signalName = (key: string) => key.replace(/_/g, ' ');
export const describeGate = (row: Ranked) => row.gate_flags?.confidence === true
  ? 'Saved confidence gate met'
  : row.gate_flags?.confidence === false ? 'Saved confidence gate not met' : 'Gate status unavailable';

export function exportCsv(name: string, contents: string) {
  const url = URL.createObjectURL(new Blob([contents], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useMarketScreen(saved: StockIdea[], preview: boolean, startOnMap = false) {
  const [picked, select] = useState<string | null>(null);
  const [filters, setFilters] = useState(initialFilters);
  const [stars, setStars] = useState<string[]>([]);
  const [chosen, choose] = useState('');
  const [view, changeView] = useState<Tab | null>(null);
  const [equal, setEqual] = useState(false);
  const rows = marketRows(saved);
  const sectors = sectorGroups(rows).map(([name]) => name).sort();
  const programs = [...new Set(rows.flatMap(row =>
    Object.keys(row.signal_scores ?? {}).filter(key => key.trim() && reading(row, key) !== null)
  ))].sort();
  const program = programs.includes(chosen) ? chosen : '';
  const current = sectors.includes(filters.sector) ? filters : { ...filters, sector: '' };
  const visible = screen(rows, current, stars);
  const selected = visible.find(row => row.ticker === picked) ?? visible[0];
  function filter(changes: Partial<Filters>) { setFilters({ ...current, ...changes }); }
  function toggle(ticker: string) { setStars(previous => toggleIdeaVote(previous, ticker)); }
  const tab = view ?? ((preview && !startOnMap) || rows.length < 2 ? 'Ranking' : 'Sector map');
  const signed = rows.some(row => (reading(row, program) ?? 0) < 0);
  return { rows, sectors, programs, program, choose, filters: current, filter, visible, stars, toggle,
    selected, select, tab, changeView, equal, setEqual, preview, signed };
}
type Screen = ReturnType<typeof useMarketScreen>;

export function MarketControls({ market, run, universe, full = false }: { market: Screen; run?: string | null; universe?: number; full?: boolean }) {
  const { rows, visible, filters, filter, program, tab, preview } = market;
  const readings = visible.map(row => reading(row, program)).filter((v): v is number => v !== null);
  const high = readings.filter(value => value >= .70).length;
  const low = readings.filter(value => value < .45).length;
  const available = visible.filter(row => savedCap(row) !== null).length;
  function download() {
    exportCsv(preview ? 'synthetic-preview.csv' : 'sigil-saved-ideas.csv', csv([
      ['run_id', 'rank', 'ticker', 'sector', 'final_score_raw', 'confidence_gate', 'program', 'program_raw', 'eligible', 'market_cap_unverified_units'],
      ...visible.map(row => [preview ? 'SYNTHETIC' : run ?? '', row.rank, row.ticker, sectorOf(row),
        reading(row,''), describeGate(row), program, program ? reading(row, program) : null, row.eligible == null ? null : String(row.eligible), savedCap(row)]),
    ]));
  }
  return <section className="market-tools" aria-label="Market workspace">
    <div className="market-tabs">
      <div role="group" aria-label="Workspace view">
        {tabs.filter(name => !preview || name === 'Sector map' || name === 'Ranking').map(name =>
          <button key={name} aria-pressed={tab === name} onClick={() => market.changeView(name)}>{name}</button>)}
      </div>
      {(tab === 'Sector map' || tab === 'Ranking') && <span>{visible.length} of {rows.length} saved ideas
        {Number.isInteger(universe) && universe! > 0 ? ' · Run universe ' + universe : ''}
      </span>}
    </div>
    {(tab === 'Sector map' || tab === 'Ranking') && rows.length > 0 && <>
      <div className="market-filters">
        <label>Find<input type="search" placeholder="Ticker or sector" value={filters.query}
          onChange={e => filter({ query: e.target.value })}/></label>
        <label>Sector<select value={filters.sector} onChange={e => filter({ sector: e.target.value })}>
          <option value="">All sectors</option>{market.sectors.map(s => <option key={s}>{s}</option>)}
        </select></label>
        <label>Final score<select value={filters.score} onChange={e => filter({ score: e.target.value as Filters['score'] })}>
          <option value="any">All ranks</option><option value="top">Top 10</option>
          <option value="high">70 or more</option><option value="low">Below 45</option><option value="zero">Zero</option><option value="missing">No evidence</option>
        </select></label>
        <label>Confidence gate<select value={filters.gate} onChange={e => filter({ gate: e.target.value as Filters['gate'] })}>
          <option value="any">Any status</option><option value="met">Met</option>
          <option value="missed">Not met</option><option value="unknown">Unknown</option>
        </select></label>
        {!preview && <label>Eligibility<select value={filters.eligibility} onChange={e=>filter({eligibility:e.target.value as Filters['eligibility']})}>
          <option value="any">All</option><option value="eligible">Eligible</option>
          <option value="excluded">Excluded</option><option value="unknown">Unknown</option>
        </select></label>}
        {tab === 'Sector map' && <>
          <label>Color by<select value={program} onChange={e => market.choose(e.target.value)}>
            <option value="">Final score</option>{market.programs.map(key =>
              <option key={key} value={key}>{signalName(key)}</option>)}
          </select></label>
          <label>Tile area<select value={market.equal ? 'equal' : 'rank'} onChange={e => market.setEqual(e.target.value === 'equal')}>
            <option value="rank">Rank bands</option><option value="equal">Equal</option>
          </select></label>
        </>}
        <button aria-pressed={filters.starred} onClick={() => filter({ starred: !filters.starred })}>
          ★ Starred ({rows.filter(r => market.stars.includes(r.ticker)).length})
        </button>
        <button onClick={() => { filter(initialFilters); market.choose(''); market.setEqual(false); }}>Reset</button>
        <button onClick={download} disabled={!visible.length}>CSV</button>
      </div>
      {tab === "Sector map" && <div className="map-guide">
        <div><strong>{program ? signalName(program) : "Final score"} × 100</strong>
        <span>{market.signed ? "Red is negative, green is positive." : "Green means a higher score. Red means a lower score."} The numbers are model scores. Prices and returns are separate.</span></div>
        <div><strong>{market.equal ? "Equal tiles" : "Larger tiles rank higher"}</strong>
        <span>{market.equal ? "Every stock has the same area within its sector." : "Within each sector, ranks 1–5 get four times the area of ranks 16+. Ranks 6–15 get twice the area."} Size ignores market cap.</span></div>
        <div><strong>{!preview&&!full&&universe && universe>rows.length ? "Viewing the shortlist" : "Reading a sector"}</strong>
        <span>{!preview&&!full&&universe && universe>rows.length ? "Choose All saved ranks to see the full distribution. " : ""}The sector count shows how many scored 70 or higher out of those measured. Select a sector to zoom in or a ticker for details.</span></div>
      </div>}
      <div className="market-counts" aria-live="polite">
        {tab === 'Sector map' && <><strong>{program ? 'Raw ' + signalName(program) : 'Final score'}</strong>
          <span>{high} at 70+</span><span>{readings.length - high - low} from 45 to under 70</span>
          <span>{low} below 45</span><span>{visible.length - readings.length} missing</span></>}
        <span>{available}/{visible.length} caps recorded</span>
        <span>{preview ? 'Synthetic sample' : full ? 'All saved ranks' : 'Top ideas only'} · raw scores × 100 · prices and returns are separate</span>
        {full && universe != null && universe !== rows.length && <span>Saved ranks differ from the run universe. Missing ranks are unavailable.</span>}
      </div>
    </>}
  </section>;
}

function Sector({ name, rows, market }: { name: string; rows: Ranked[]; market: Screen }) {
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 260, height: 135 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width && height) setSize({ width, height });
    });
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const { width, height } = size;
  const tiles = treemap(rows, width, height, market.equal);
  const high = rows.filter(row => (reading(row, market.program) ?? -Infinity) >= .7).length;
  const recorded = rows.filter(row => reading(row, market.program) !== null).length;
  return <section className="market-group" style={{ flex: rows.length + ' 1 ' + Math.round(129 * Math.sqrt(rows.length) + 32) + 'px' }}>
    <button className="market-sector" aria-pressed={market.filters.sector === name}
      onClick={() => market.filter({ sector: market.filters.sector === name ? '' : name })}>
      <strong>{name}</strong><span>{high}/{recorded} at 70+</span>
    </button>
    <div className="market-layout" ref={container} style={{ minHeight: Math.max(96, Math.ceil(14000 * rows.length / width)) }}>
      {tiles.map(({row, x, y, width: w, height: h}) => {
        const value = reading(row, market.program);
        const score = value === null ? 'Missing' : formatSavedScore(value);
        const text = row.ticker + ' · Rank ' + row.rank + ' · ' + (signalName(market.program) || 'Final score') + ' ' + score;
        return <button className="market-tile" key={row.ticker} title={text} aria-label={text}
          aria-pressed={market.selected?.ticker === row.ticker} onClick={() => market.select(row.ticker)}
          style={{ left: x / width * 100 + '%', top: y / height * 100 + '%',
            width: w / width * 100 + '%', height: h / height * 100 + '%', background: tone(value,market.signed) }}>
          <strong>{market.stars.includes(row.ticker) && '★ '}{row.ticker}</strong><span>{score}</span>
        </button>;
      })}
    </div>
  </section>;
}

export function SectorMap({ market }: { market: Screen }) {
  return <section className="market-map" aria-label="Sector map">

    <div className="market-scale"><span>{market.signed?'≤ −70':'Low'}</span>
      {(market.signed?[-.7,-.45,-.22,-.05,0,.05,.22,.45,.7]:[0,.25,.35,.4,.5,.59,.65,.7,.8]).map(n => <i key={n} style={{backgroundColor:tone(n,market.signed)}}/>)}
      <span>{market.signed?'≥ +70':'High'}</span><span>Striped = missing</span>
    </div>
    <div className="market-groups">{sectorGroups(market.visible).map(([name, rows]) =>
      <Sector key={name} name={name} rows={rows} market={market}/>)}</div>
    <p className="home-caption">Sector totals exclude missing scores. Choose the sector name again to zoom out.</p>
  </section>;
}
