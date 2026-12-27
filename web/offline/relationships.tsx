import { createRoot } from "react-dom/client";
import { Workspace, etfSnapshot } from "../src/components/Relationships";
import { readPanel } from "../src/lib/relationshipData";
import archive from "../public/research/diversified-history.json";
import privateData from "local:panel";

const datasets=[etfSnapshot(archive)];
if(privateData)datasets.unshift({
  name:"Stocks & commodities",panel:readPanel(privateData),
  note:"Private Yahoo Finance archive of adjusted closes for 36 survivor-selected US stocks, SPY and the CORN and DBA funds. These funds are proxies for commodity exposure. Membership is retrospective."
});
createRoot(document.getElementById("root")!).render(<main><Workspace datasets={datasets}/></main>);
