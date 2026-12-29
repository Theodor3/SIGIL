import { simulate, type SimulationInput } from "./simulation";
import { challenge } from "./challenge";
import { seedStress, type SeedRequest } from "./seed";

type ForecastRequest = { dates: string[]; closes: number[]; sessions: number };
self.onmessage = ({data}: MessageEvent<SimulationInput | ForecastRequest | SeedRequest>) => {
  try {
    if ("kind" in data) {
      const result = seedStress(data, progress => self.postMessage({ progress }));
      self.postMessage({ result });
      return;
    }
    self.postMessage({result: "dates" in data
      ? challenge(data.dates, data.closes, data.sessions)
      : simulate(data)});
  } catch (e) {
    self.postMessage({error: e instanceof Error ? e.message : "Simulation failed."});
  }
};
