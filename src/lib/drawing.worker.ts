/// <reference lib="webworker" />
import { drawingPixels } from './drawing';

/** Makes the drawing view off the main thread so the page stays responsive. */
self.onmessage = (e: MessageEvent<{ data: Uint8ClampedArray; w: number; h: number }>) => {
  const { data, w, h } = e.data;
  const out = drawingPixels(data, w, h);
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(out, [out.buffer]);
};
