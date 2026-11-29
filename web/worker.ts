import { createScramblePlan, renderScrambleGif, type ScramblePlan, type ScrambleRenderOptions } from "../src/renderer.js";

declare const self: DedicatedWorkerGlobalScope;

export interface WorkerRenderRequest {
  id: number;
  text: string;
  options: ScrambleRenderOptions;
}

export type WorkerRenderResponse =
  | {
      id: number;
      ok: true;
      bytes: Uint8Array<ArrayBuffer>;
      plan: ScramblePlan;
      elapsedMs: number;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

self.onmessage = (event: MessageEvent<WorkerRenderRequest>) => {
  const { id, text, options } = event.data;
  const startedAt = performance.now();
  try {
    const plan = createScramblePlan(text, options);
    const raw = renderScrambleGif(text, options);
    const bytes = new Uint8Array(raw);
    const elapsedMs = Math.max(1, Math.round(performance.now() - startedAt));
    const message: WorkerRenderResponse = { id, ok: true, bytes, plan, elapsedMs };
    self.postMessage(message, [bytes.buffer]);
  } catch (error) {
    const message: WorkerRenderResponse = {
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(message);
  }
};
