/// <reference lib="webworker" />
import { enhancePixels } from './enhance';

/** Runs "Brighten" off the main thread so the page stays responsive on big phone photos. */
self.onmessage = (e: MessageEvent<{ data: Uint8ClampedArray; w: number; h: number }>) => {
  const { data, w, h } = e.data;
  const out = enhancePixels(data, w, h);
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(out, [out.buffer]);
};
