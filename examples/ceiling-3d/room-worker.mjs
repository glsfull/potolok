// The storefront build resolves the Three.js imports for workers without an HTML import map.
import { createRoom3d } from './room3d.mjs';

let room;
self.onmessage = async ({ data }) => {
  if (data.init) {
    try {
      const context = data.canvas.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' });
      if (!context || !self.requestAnimationFrame) throw new Error('Worker WebGL unavailable');
      room = await createRoom3d(null, data.cfg, {
        compact: true, context, size: data.size,
        onFrame: view => postMessage({ view }),
        onMoving: moving => postMessage({ moving }),
      });
      postMessage({ ready: true });
    } catch {
      postMessage({ unavailable: true });
    }
  } else {
    room[data.method](...data.args);
  }
};
