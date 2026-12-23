// Bundler entry point. The portable package substitutes offline.js for this file.
import perspective from '@perspective-dev/client';
import viewerRuntime from '@perspective-dev/viewer';
import '@perspective-dev/viewer-datagrid';
import '@perspective-dev/viewer-charts';
import '@perspective-dev/viewer/dist/css/pro-dark.css';
import serverWasm from '@perspective-dev/server/dist/wasm/perspective-server.wasm?url';
import viewerWasm from '@perspective-dev/viewer/dist/wasm/perspective-viewer.wasm?url';

export async function startWorker() {
  await viewerRuntime.init({server:fetch(serverWasm),viewer:fetch(viewerWasm)});
  return perspective.worker();
}
