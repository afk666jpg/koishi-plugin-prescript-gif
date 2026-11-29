import { createScramblePlan, renderScrambleGif, segmentText, type ScramblePlan, type ScrambleRenderOptions } from "../src/renderer.js";
import type { WorkerRenderRequest, WorkerRenderResponse } from "./worker.js";

interface StudioDefaults {
  text: string;
  decorations: boolean;
  prefix: string;
  suffix: string;
  chars: string;
  seed: string;
  decodeMs: number;
  settleMs: number;
  frameDelayMs: number;
  timeOffsetMs: string;
  loopCount: number;
  cellSize: number;
  canvasWidth: number;
  canvasHeight: number;
  maxWidth: number;
  maxBytes: number;
}

const DEFAULTS: StudioDefaults = {
  text: "CLEAR",
  decorations: true,
  prefix: "_",
  suffix: "._",
  chars: "",
  seed: "",
  decodeMs: 2200,
  settleMs: 1200,
  frameDelayMs: 40,
  timeOffsetMs: "",
  loopCount: 0,
  cellSize: 2,
  canvasWidth: 675,
  canvasHeight: 270,
  maxWidth: 900,
  maxBytes: 2 * 1024 * 1024,
};

function requireElement<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing required element: ${selector}`);
  return element;
}

const els = {
  inputText: requireElement<HTMLTextAreaElement>("#input-text"),
  charCount: requireElement<HTMLElement>("#char-count"),
  errorBanner: requireElement<HTMLElement>("#error-banner"),
  previewStage: requireElement<HTMLElement>("#preview-stage"),
  previewImg: requireElement<HTMLImageElement>("#preview-img"),
  previewLoading: requireElement<HTMLElement>("#preview-loading"),
  statDimensions: requireElement<HTMLElement>("#stat-dimensions"),
  statFrames: requireElement<HTMLElement>("#stat-frames"),
  statDuration: requireElement<HTMLElement>("#stat-duration"),
  statSize: requireElement<HTMLElement>("#stat-size"),
  statElapsed: requireElement<HTMLElement>("#stat-elapsed"),
  btnSave: requireElement<HTMLButtonElement>("#btn-save"),
  btnGenerate: requireElement<HTMLButtonElement>("#btn-generate"),
  btnReplay: requireElement<HTMLButtonElement>("#btn-replay"),
  btnSeed: requireElement<HTMLButtonElement>("#btn-seed"),
  btnCopyCmd: requireElement<HTMLButtonElement>("#btn-copy-cmd"),
  btnReset: requireElement<HTMLButtonElement>("#btn-reset"),
  optDecorations: requireElement<HTMLInputElement>("#opt-decorations"),
  optPrefix: requireElement<HTMLInputElement>("#opt-prefix"),
  optSuffix: requireElement<HTMLInputElement>("#opt-suffix"),
  optChars: requireElement<HTMLInputElement>("#opt-chars"),
  optSeed: requireElement<HTMLInputElement>("#opt-seed"),
  optDecodeMs: requireElement<HTMLInputElement>("#opt-decode-ms"),
  optDecodeMsRange: requireElement<HTMLInputElement>("#opt-decode-ms-range"),
  optSettleMs: requireElement<HTMLInputElement>("#opt-settle-ms"),
  optSettleMsRange: requireElement<HTMLInputElement>("#opt-settle-ms-range"),
  optFrameDelay: requireElement<HTMLInputElement>("#opt-frame-delay"),
  optFrameDelayRange: requireElement<HTMLInputElement>("#opt-frame-delay-range"),
  optTimeOffset: requireElement<HTMLInputElement>("#opt-time-offset"),
  optLoopCount: requireElement<HTMLInputElement>("#opt-loop-count"),
  optCellSize: requireElement<HTMLInputElement>("#opt-cell-size"),
  optCellSizeRange: requireElement<HTMLInputElement>("#opt-cell-size-range"),
  optCanvasWidth: requireElement<HTMLInputElement>("#opt-canvas-width"),
  optCanvasHeight: requireElement<HTMLInputElement>("#opt-canvas-height"),
  optMaxWidth: requireElement<HTMLInputElement>("#opt-max-width"),
  optMaxBytes: requireElement<HTMLSelectElement>("#opt-max-bytes"),
};

const bgButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-bg]"));
const presetButtons = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-preset]"));
const terminalChassis = document.querySelector<HTMLElement>("#terminal-chassis");
const terminalStatusText = document.querySelector<HTMLElement>("#terminal-status-text");

let currentUrl: string | null = null;
let lastText = DEFAULTS.text;
let requestSeq = 0;
let debounceTimer: number | undefined;
let worker: Worker | null = null;
let workerDisabled = false;
let copyFeedbackTimer: number | undefined;

function createRenderWorker(): Worker | null {
  if (workerDisabled || typeof Worker === "undefined") return null;
  try {
    const instance = new Worker("./worker.js");
    instance.onmessage = (event: MessageEvent<WorkerRenderResponse>) => {
      handleRenderResponse(event.data);
    };
    instance.onerror = () => {
      workerDisabled = true;
      worker?.terminate();
      worker = null;
      const currentReq = requestSeq;
      renderInlineFallback(currentReq);
    };
    return instance;
  } catch {
    workerDisabled = true;
    return null;
  }
}

function parseOptionalInt(value: string): number | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return undefined;
  return Math.round(parsed);
}

function parseNumber(input: HTMLInputElement, fallback: number): number {
  const parsed = Number(input.value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function collectOptions(): ScrambleRenderOptions {
  const decorations = els.optDecorations.checked;
  const chars = els.optChars.value;
  const seed = parseOptionalInt(els.optSeed.value);
  const timeOffsetMs = parseOptionalInt(els.optTimeOffset.value);

  const options: ScrambleRenderOptions = {
    decorations,
    prefix: els.optPrefix.value,
    suffix: els.optSuffix.value,
    decodeMs: parseNumber(els.optDecodeMs, DEFAULTS.decodeMs),
    settleMs: parseNumber(els.optSettleMs, DEFAULTS.settleMs),
    frameDelayMs: parseNumber(els.optFrameDelay, DEFAULTS.frameDelayMs),
    loopCount: parseNumber(els.optLoopCount, DEFAULTS.loopCount),
    cellSize: parseNumber(els.optCellSize, DEFAULTS.cellSize),
    canvasWidth: parseNumber(els.optCanvasWidth, DEFAULTS.canvasWidth),
    canvasHeight: parseNumber(els.optCanvasHeight, DEFAULTS.canvasHeight),
    maxWidth: parseNumber(els.optMaxWidth, DEFAULTS.maxWidth),
    maxBytes: Number(els.optMaxBytes.value) || DEFAULTS.maxBytes,
  };

  if (chars.trim().length > 0) options.chars = chars;
  if (seed !== undefined) options.seed = seed;
  if (timeOffsetMs !== undefined) options.timeOffsetMs = timeOffsetMs;
  return options;
}

function updateCharCounter(): void {
  const trimmed = els.inputText.value.replace(/\r\n?/g, "\n").trim();
  const count = trimmed ? segmentText(trimmed).length : 0;
  els.charCount.textContent = `${count} / 120`;
  els.charCount.classList.toggle("is-over", count > 120);
}

function syncDecorationState(): void {
  const enabled = els.optDecorations.checked;
  els.optPrefix.disabled = !enabled;
  els.optSuffix.disabled = !enabled;
}

function setLoading(loading: boolean): void {
  els.previewLoading.hidden = !loading;
  els.previewStage.classList.toggle("is-loading", loading);
  if (terminalChassis) {
    terminalChassis.classList.toggle("is-decoding", loading);
    if (loading) terminalChassis.classList.remove("is-error");
  }
  if (terminalStatusText && loading) {
    terminalStatusText.textContent = "DECODING PRESCRIPT...";
  }
}

function showError(message: string | null): void {
  if (!message) {
    els.errorBanner.hidden = true;
    els.errorBanner.textContent = "";
    return;
  }
  els.errorBanner.hidden = false;
  els.errorBanner.textContent = message;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function updateTelemetry(plan: ScramblePlan, byteLength: number, elapsedMs: number): void {
  const totalSeconds = ((plan.frames * plan.frameDelayMs) / 1000).toFixed(2);
  els.statFrames.textContent = `${plan.frames} 帧`;
  els.statDuration.textContent = `${totalSeconds} s`;
  els.statSize.textContent = formatBytes(byteLength);
  els.statElapsed.textContent = `${elapsedMs} ms`;
}

function handleRenderResponse(response: WorkerRenderResponse): void {
  if (response.id !== requestSeq) return;
  setLoading(false);

  if (!response.ok) {
    if (terminalChassis) {
      terminalChassis.classList.remove("is-decoding");
      terminalChassis.classList.add("is-error");
    }
    if (terminalStatusText) {
      terminalStatusText.textContent = "SIGNAL ERROR";
    }
    showError(response.error);
    return;
  }

  if (terminalChassis) {
    terminalChassis.classList.remove("is-decoding", "is-error");
  }
  if (terminalStatusText) {
    terminalStatusText.textContent = "PRESCRIPT LOCKED";
  }
  showError(null);
  const blob = new Blob([response.bytes], { type: "image/gif" });
  const nextUrl = URL.createObjectURL(blob);
  const prevUrl = currentUrl;
  currentUrl = nextUrl;

  els.previewImg.onload = () => {
    if (els.previewImg.naturalWidth && els.previewImg.naturalHeight) {
      els.statDimensions.textContent = `${els.previewImg.naturalWidth} × ${els.previewImg.naturalHeight}`;
    }
  };
  els.previewImg.src = nextUrl;
  if (prevUrl) URL.revokeObjectURL(prevUrl);

  els.btnSave.disabled = false;
  els.btnReplay.disabled = false;
  updateTelemetry(response.plan, response.bytes.byteLength, response.elapsedMs);
}

function renderInlineFallback(id: number): void {
  const text = els.inputText.value;
  const options = collectOptions();
  const startedAt = performance.now();
  try {
    const plan = createScramblePlan(text, options);
    const bytes = new Uint8Array(renderScrambleGif(text, options));
    const elapsedMs = Math.max(1, Math.round(performance.now() - startedAt));
    handleRenderResponse({ id, ok: true, bytes, plan, elapsedMs });
  } catch (error) {
    handleRenderResponse({
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

function triggerRender(): void {
  window.clearTimeout(debounceTimer);
  requestSeq += 1;
  const id = requestSeq;
  const text = els.inputText.value;
  lastText = text;
  const options = collectOptions();
  setLoading(true);

  if (!worker && !workerDisabled) {
    worker = createRenderWorker();
  }

  if (worker) {
    const payload: WorkerRenderRequest = { id, text, options };
    worker.postMessage(payload);
  } else {
    renderInlineFallback(id);
  }
}

function scheduleRender(delayMs = 260): void {
  window.clearTimeout(debounceTimer);
  debounceTimer = window.setTimeout(() => {
    triggerRender();
  }, delayMs);
}

function buildDownloadFilename(text: string): string {
  const slug = text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug ? `prescript-${slug}.gif` : "prescript.gif";
}

function saveCurrentGif(): void {
  if (!currentUrl) return;
  const link = document.createElement("a");
  link.href = currentUrl;
  link.download = buildDownloadFilename(lastText);
  document.body.append(link);
  link.click();
  link.remove();
}

function replayCurrentGif(): void {
  if (!currentUrl) return;
  const targetUrl = currentUrl;
  els.previewImg.src = "";
  window.requestAnimationFrame(() => {
    if (currentUrl === targetUrl) {
      els.previewImg.src = targetUrl;
    }
  });
}

function applyRandomSeed(): void {
  const nextSeed = Math.floor(Math.random() * 0xffffffff);
  els.optSeed.value = String(nextSeed);
  triggerRender();
}

async function copyKoishiCommand(): Promise<void> {
  const singleLine = els.inputText.value.replace(/\r\n?/g, "\n").trim() || "CLEAR";
  const commandText = `/prescript ${singleLine}`;
  try {
    await navigator.clipboard.writeText(commandText);
    els.btnCopyCmd.textContent = "已复制指令";
  } catch {
    els.btnCopyCmd.textContent = commandText;
  }
  window.clearTimeout(copyFeedbackTimer);
  copyFeedbackTimer = window.setTimeout(() => {
    els.btnCopyCmd.textContent = "复制 Koishi 指令";
  }, 1600);
}

function applyParamDefaults(): void {
  els.optDecorations.checked = DEFAULTS.decorations;
  els.optPrefix.value = DEFAULTS.prefix;
  els.optSuffix.value = DEFAULTS.suffix;
  els.optChars.value = DEFAULTS.chars;
  els.optSeed.value = DEFAULTS.seed;
  els.optDecodeMs.value = String(DEFAULTS.decodeMs);
  els.optDecodeMsRange.value = String(DEFAULTS.decodeMs);
  els.optSettleMs.value = String(DEFAULTS.settleMs);
  els.optSettleMsRange.value = String(DEFAULTS.settleMs);
  els.optFrameDelay.value = String(DEFAULTS.frameDelayMs);
  els.optFrameDelayRange.value = String(DEFAULTS.frameDelayMs);
  els.optTimeOffset.value = DEFAULTS.timeOffsetMs;
  els.optLoopCount.value = String(DEFAULTS.loopCount);
  els.optCellSize.value = String(DEFAULTS.cellSize);
  els.optCellSizeRange.value = String(DEFAULTS.cellSize);
  els.optCanvasWidth.value = String(DEFAULTS.canvasWidth);
  els.optCanvasHeight.value = String(DEFAULTS.canvasHeight);
  els.optMaxWidth.value = String(DEFAULTS.maxWidth);
  els.optMaxBytes.value = String(DEFAULTS.maxBytes);
  syncDecorationState();
}

function bindSyncedRange(range: HTMLInputElement, numberInput: HTMLInputElement): void {
  range.addEventListener("input", () => {
    numberInput.value = range.value;
    scheduleRender(120);
  });
  numberInput.addEventListener("input", () => {
    const parsed = Number(numberInput.value);
    if (Number.isFinite(parsed)) {
      const min = Number(range.min);
      const max = Number(range.max);
      range.value = String(Math.max(min, Math.min(max, parsed)));
    }
    scheduleRender(220);
  });
}

function bindEvents(): void {
  els.inputText.addEventListener("input", () => {
    updateCharCounter();
    scheduleRender(260);
  });

  els.inputText.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      triggerRender();
    }
  });

  for (const button of presetButtons) {
    button.addEventListener("click", () => {
      const preset = button.dataset.preset?.replace(/\\n/g, "\n") ?? "";
      els.inputText.value = preset;
      updateCharCounter();
      triggerRender();
    });
  }

  for (const button of bgButtons) {
    button.addEventListener("click", () => {
      const mode = button.dataset.bg ?? "terminal";
      els.previewStage.dataset.bg = mode;
      for (const peer of bgButtons) {
        const active = peer === button;
        peer.classList.toggle("is-active", active);
        peer.setAttribute("aria-pressed", String(active));
      }
    });
  }

  els.optDecorations.addEventListener("change", () => {
    syncDecorationState();
    triggerRender();
  });

  for (const input of [els.optPrefix, els.optSuffix, els.optChars, els.optSeed, els.optTimeOffset, els.optLoopCount, els.optCanvasWidth, els.optCanvasHeight, els.optMaxWidth]) {
    input.addEventListener("input", () => scheduleRender(260));
  }

  els.optMaxBytes.addEventListener("change", () => triggerRender());

  bindSyncedRange(els.optDecodeMsRange, els.optDecodeMs);
  bindSyncedRange(els.optSettleMsRange, els.optSettleMs);
  bindSyncedRange(els.optFrameDelayRange, els.optFrameDelay);
  bindSyncedRange(els.optCellSizeRange, els.optCellSize);

  els.btnSave.addEventListener("click", saveCurrentGif);
  els.btnGenerate.addEventListener("click", triggerRender);
  els.btnReplay.addEventListener("click", replayCurrentGif);
  els.btnSeed.addEventListener("click", applyRandomSeed);
  els.btnCopyCmd.addEventListener("click", () => {
    void copyKoishiCommand();
  });
  els.btnReset.addEventListener("click", () => {
    applyParamDefaults();
    triggerRender();
  });

  window.addEventListener("beforeunload", () => {
    if (currentUrl) URL.revokeObjectURL(currentUrl);
    worker?.terminate();
  });
}

function init(): void {
  els.inputText.value = DEFAULTS.text;
  applyParamDefaults();
  updateCharCounter();
  bindEvents();
  triggerRender();
}

init();
