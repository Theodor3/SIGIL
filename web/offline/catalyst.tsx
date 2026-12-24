import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Link, Route, Routes, useLocation } from "react-router-dom";
import Catalyst from "../src/components/Catalyst";
import GasMap from "../src/components/GasMap";
import OptionScenarios from "../src/components/OptionScenarios";
import { Odds } from "../src/pages/Replay";
import credits from "../public/research/corn-planting/licenses.txt";

const home="/experiments/catalyst";
const routes=[
  [home,"Catalyst replay","Step through the evidence. Compare three uses of the same $10,000."],
  ["/experiments/natural-gas","Natural gas map","Select a state, a January week and a producer to carry into the replay."],
  ["/experiments?desk=options","Options lab","Inspect the fictional QuantLib example or load a local scenario report."],
  ["/experiments/replay/odds","Fed event contracts","Explore two-sided quotes across seven archived meetings."]
];

function Workspace() {
  const {pathname,search}=useLocation();
  const lab=new URLSearchParams(search).get("desk")==="options";
  useEffect(()=>{window.scrollTo(0,0);},[pathname,lab]);
  return <>
    <header className="offline-top">
      <Link to={home}>SIGIL</Link>
      {pathname!=="/" && pathname!==home && <Link to={home}>← Catalyst replay</Link>}
      <span>Offline research</span>
    </header>
    <main>
      <Routes>
        <Route path="/" element={<Catalyst/>}/>
        <Route path={home} element={<Catalyst/>}/>
        <Route path="/experiments/natural-gas" element={<GasMap credits={credits}/>}/>
        <Route path="/experiments/replay/odds" element={<section className="rp"><Odds/></section>}/>
        <Route path="/experiments" element={lab ? <OptionScenarios/> :
          <section className="ct"><h1>Included studies</h1>
            {routes.map(([to,name,description])=><div key={to} className="ct-panel" style={{marginTop:16}}>
              <h2><Link to={to}>{name}</Link></h2><p>{description}</p>
            </div>)}
          </section>}/>
        <Route path="*" element={<Link to="/experiments">See included studies</Link>}/>
      </Routes>
    </main>
    <footer>Saved observations and fictional scenarios. Source links open external sites. No account connection or order entry.</footer>
  </>;
}

createRoot(document.getElementById("root")!).render(<HashRouter><Workspace/></HashRouter>);
