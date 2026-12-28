import { lazy, Suspense } from "react";
import { Outlet, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import LoginGate from "./components/LoginGate";

const StockIdeas = lazy(() => import("./pages/StockIdeas"));
const Overview = lazy(() => import("./pages/Overview"));
const Signals = lazy(() => import("./pages/Signals"));
const Portfolio = lazy(() => import("./pages/Portfolio"));
const PaperLeague = lazy(() => import("./pages/PaperLeague"));
const Markets = lazy(() => import("./pages/Markets"));
const Research = lazy(() => import("./pages/Research"));
const Compare = lazy(() => import("./pages/Compare"));
const Data = lazy(() => import("./pages/Data"));
const Performance = lazy(() => import("./pages/Performance"));
const Lab = lazy(() => import("./pages/Lab"));
const System = lazy(() => import("./pages/System"));
const DevBoard = lazy(() => import("./pages/DevBoard"));
const Experiments = lazy(() => import("./pages/Experiments"));
const GasMap = lazy(() => import("./components/GasMap"));
const Catalyst = lazy(() => import("./components/Catalyst"));
const CornChain = lazy(() => import("./components/CropChain"));
const WeatherMap = lazy(() => import("./components/ResearchMaps/WeatherMap"));
const ResearchSignals = lazy(() => import("./components/ResearchSignals"));
const CottonStudy = lazy(() => import("./pages/CottonStudy"));
const RippleLab = lazy(() => import("./pages/RippleLab"));
const StrategyLab = lazy(() => import("./pages/StrategyLab"));
const MarketStrategy = lazy(() => import("./pages/MarketStrategy"));
const DiversifiedStrategy = lazy(() => import("./pages/DiversifiedStrategy"));
const Relationships = lazy(() => import("./components/Relationships"));
const GuidanceAudit = lazy(() => import("./pages/GuidanceAudit"));
const FreightEvidence = lazy(() => import("./pages/FreightEvidence"));
const StrategyDesk = lazy(() => import("./pages/StrategyDesk"));
const Replay = lazy(() => import("./pages/Replay"));

// Keep the login gate, navigation and socket mounted while a page downloads.
function PageOutlet() {
  return (
    <Suspense fallback={<p role="status" className="p-4 text-sm text-sigil-muted">Loading page...</p>}>
      <Outlet />
    </Suspense>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<PageOutlet />}>
        <Route path="ripple-lab" element={<RippleLab />} />
        <Route path="strategy-lab" element={<StrategyLab />} />
        <Route path="market-strategy" element={<MarketStrategy />} />
      </Route>
      <Route element={<LoginGate><Layout /></LoginGate>}>
        <Route element={<PageOutlet />}>
          <Route index element={<StockIdeas />} />
          <Route path="overview" element={<Overview />} />
          <Route path="signals" element={<Signals />} />
          <Route path="data" element={<Data />} />
          <Route path="portfolio" element={<Portfolio />} />
          <Route path="paper-league" element={<PaperLeague />} />
          <Route path="markets" element={<Markets />} />
          <Route path="research" element={<Research />} />
          <Route path="compare" element={<Compare />} />
          <Route path="performance" element={<Performance />} />
          {/* legacy bookmark */}
          <Route path="backtest" element={<Performance />} />
          <Route path="lab" element={<Lab />} />
          <Route path="experiments" element={<Experiments />} />
          <Route path="experiments/natural-gas" element={<GasMap />} />
          <Route path="experiments/catalyst" element={<Catalyst />} />
          <Route path="experiments/corn-chain" element={<CornChain />} />
          <Route path="experiments/weather-map" element={<WeatherMap />} />
          <Route path="experiments/research-signals" element={<ResearchSignals />} />
          <Route path="experiments/cotton-forecast" element={<CottonStudy />} />
          {(["rankings", "opening", "concentration", "sector-risk"] as const).map(tool =>
            <Route key={tool} path={`experiments/${tool}`} element={<StrategyDesk tool={tool} />} />
          )}
          <Route path="experiments/replay/:track" element={<Replay />} />
          <Route path="experiments/guidance-audit" element={<GuidanceAudit />} />
          <Route path="experiments/freight-evidence" element={<FreightEvidence />} />
          <Route path="experiments/market-strategy" element={<MarketStrategy />} />
          <Route path="experiments/diversified-strategy" element={<DiversifiedStrategy />} />
          <Route path="experiments/relationships" element={<Relationships />} />
          <Route path="experiments/freight-strategy" element={<StrategyLab />} />
          <Route path="experiments/ripple-lab" element={<RippleLab />} />
          <Route path="experiments/:experimentId" element={<Experiments />} />
          <Route path="system" element={<System />} />
          <Route path="dev-board" element={<DevBoard />} />
        </Route>
      </Route>
    </Routes>
  );
}
