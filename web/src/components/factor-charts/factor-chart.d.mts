// Narrow typings for Sigil's bundled TradingView Lightweight Charts 5.4.0 exports.
export const licenses: string;
export const LineSeries: unique symbol;
interface ChartLine {
  setData(data: { time: number; value: number }[]): void;
}
interface LineChart {
  addSeries(definition: typeof LineSeries, options: {
    color: string; lineWidth: 1 | 2 | 3; priceLineVisible: boolean; lastValueVisible: boolean;
  }): ChartLine;
  timeScale(): { fitContent(): void };
  subscribeCrosshairMove(callback: (event: { time?: number }) => void): void;
  remove(): void;
}
export function createChart(el: HTMLElement, options: {
  autoSize: boolean;
  layout: { background: {color: string; type: 'solid'}; textColor: string; fontSize: number; attributionLogo: boolean };
  grid: { horzLines: {color: string}; vertLines: {visible: boolean} };
  crosshair: { mode: 0 | 1 };
  timeScale: { borderColor: string; minBarSpacing: number; lockVisibleTimeRangeOnResize: boolean };
  rightPriceScale: { borderVisible: boolean };
  handleScroll: { mouseWheel: boolean; vertTouchDrag: boolean };
  handleScale: { mouseWheel: boolean };
}): LineChart;
