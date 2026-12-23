// The prebuilt browser modules register WASM paths relative to their own
// URLs. Preserve the sibling package layout so the worker can choose its
// engine locally. The viewer initializes its own WASM during import.
export async function startWorker() {
  const {default: perspective} = await import('./packages/client/dist/cdn/perspective.js');
  await import('./packages/viewer/dist/cdn/perspective-viewer.js');
  await import('./packages/viewer-datagrid/dist/cdn/perspective-viewer-datagrid.js');
  await import('./packages/viewer-charts/dist/cdn/perspective-viewer-charts.js');
  return perspective.worker();
}
