import { Link } from "react-router-dom";
import "./Experiments.css";
import CottonForecast from "../components/CottonForecast";

export default function CottonStudy() {
  return (
    <div className="experiment-research">
      <Link className="research-back" to="/experiments">← All studies</Link>
      <h1 className="text-2xl">Cotton forecast revisions</h1>
      <CottonForecast />
    </div>
  );
}
