# Rebuild the offline factor chart

The React wrapper `web/src/components/FactorChart.tsx` draws the two supplied series with TradingView Lightweight Charts. Its local `factor-charts` directory contains one browser module and a narrow TypeScript declaration. The production chart does not contact TradingView or require an external package at runtime.

## Sources

| Upstream | Revision | License |
| --- | --- | --- |
| [Lightweight Charts 5.4.0](https://github.com/tradingview/lightweight-charts/tree/02728f277b7a3c780acc246b9a4c591002613dd6) | `02728f277b7a3c780acc246b9a4c591002613dd6` | Apache-2.0 |
| [fancy-canvas 2.1.0](https://github.com/tradingview/fancy-canvas/tree/7ece7601f05b624496f485cee65789ad691427df) | `7ece7601f05b624496f485cee65789ad691427df` | MIT |

Use the exact source trees with LF line endings. The [Lightweight Charts archive](https://codeload.github.com/tradingview/lightweight-charts/zip/02728f277b7a3c780acc246b9a4c591002613dd6) has SHA-256 `1edcc88070e6a0b7446afa7612b0e3081ef425c12fe57055f7c67f84126bc51b`. The builder checks the individual fancy-canvas Git blobs, including its license.

## Reproduce

Use the project's esbuild 0.25.12 and run from `web/`. Supply local, extracted source directories, each containing its own `src` subdirectory. The last argument is the destination folder.

```sh
node scripts/rebuild-factor-chart.cjs /path/to/lightweight-charts /path/to/fancy-canvas src/components/factor-charts
```

This builds a minified ESM subset with the chart factory, line series and license text. Its SHA-256 should be `8467ec1f836bfa5643a70596539d612b6e773256eb2a5f59d5897bbfe2c016ef` using the pinned inputs. The upstream source files are unmodified. The fingerprint applies to the generated module before any further Vite transforms. Keep the link, attribution logo and expandable copyright and license text in both the local and hosted interfaces.

Supply strictly increasing ISO dates and finite index values. Both series use the same date sequence. The component displays a warning on invalid input. The user can inspect a point using the chart crosshair or keyboard-accessible date slider.
