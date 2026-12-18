/* Physics-Lab M39：仿真扫描 Worker。只接收结构化参数，不访问主页面场景。 */
'use strict';
importScripts('vendor/matter.min.js', 'physics-engine/physics-engine.js?v=1.0.0', 'lab-core.js?v=3.31.3');
LabCore.bindMatter(Matter);

self.onmessage = function (event) {
  const data = event.data || {};
  if (data.type !== 'run') return;
  try {
    const result = LabCore.simulateScan(Matter, data.relationId, data.params, {
      samples: data.samples,
      onProgress(done, total) { self.postMessage({ type: 'progress', id: data.id, done, total }); },
    });
    self.postMessage({ type: 'result', id: data.id, result });
  } catch (error) {
    self.postMessage({ type: 'error', id: data.id, message: error && error.message ? error.message : String(error) });
  }
};
