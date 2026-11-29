import { GifWriter } from "omggif";

import { FONT_HEIGHT, FONT_WIDTH, glyphFor, SCRAMBLE_CHARACTERS } from "./font.js";

export interface ScrambleRenderOptions {
  seed?: number;
  /** 字符扰动池，沿用 ScrambleText 的 chars 概念。 */
  chars?: string;
  /** 是否在最终文字两端显示食指风格装饰；默认开启。 */
  decorations?: boolean;
  /** 头部装饰字符；decorations 开启时默认是下划线。 */
  prefix?: string;
  /** 尾部装饰字符；decorations 开启时默认是 ._。 */
  suffix?: string;
  /** 每个字符槽开始解码之间的间隔；未设置时按总解码时长均匀分布。 */
  timeOffsetMs?: number;
  cellSize?: number;
  frameDelayMs?: number;
  decodeMs?: number;
  settleMs?: number;
  maxWidth?: number;
  canvasWidth?: number;
  canvasHeight?: number;
  loopCount?: number;
  maxBytes?: number;
}

export interface ScramblePlan {
  readonly text: string;
  readonly frames: number;
  readonly lockFrames: readonly number[];
  readonly frameDelayMs: number;
  readonly decodeFrames: number;
  readonly settleFrames: number;
}

interface TextLine {
  readonly characters: readonly string[];
  readonly start: number;
}

const TRANSPARENT = 0x000000;
const BLUE = 0x1f6ef1;
const CYAN = 0x95ffff;
const DARK_CYAN = 0x5bdfe7;
// The reference frame uses a 2 px logical grid: 39 columns x 52 rows gives
// the 78 x 104 px character box while keeping one shared advance for every
// glyph.  This leaves the blue outline inside the slot instead of clipping it
// against the neighbouring character.
const DEFAULT_CELL_SIZE = 2;
const DEFAULT_CANVAS_WIDTH = 675;
const DEFAULT_CANVAS_HEIGHT = 270;
const LETTER_GAP = 2;
// A word space is measured in the same logical grid as a glyph. The previous
// 4 px advance was effectively invisible beside a 78 px character slot.
const SPACE_WIDTH = 12;
const TAB_WIDTH = SPACE_WIDTH * 4;
const DEFAULT_FRAME_DELAY = 40;
const DEFAULT_DECODE_MS = 2200;
const DEFAULT_SETTLE_MS = 1200;
const MAX_TEXT_LENGTH = 120;
const MAX_DECORATION_LENGTH = 16;
const DEFAULT_PREFIX = "_";
const DEFAULT_SUFFIX = "._";

export function createScramblePlan(input: string, options: ScrambleRenderOptions = {}): ScramblePlan {
  const baseText = normalizeText(input);
  const text = applyDecorations(baseText, options);
  const frameDelayMs = clampInt(options.frameDelayMs ?? DEFAULT_FRAME_DELAY, 20, 200);
  const characters = segmentText(text);
  const characterCount = characters.filter((character) => !isFixedCharacter(character)).length;
  const timeOffsetFrames = options.timeOffsetMs == null ? undefined : Math.max(0, Math.ceil(options.timeOffsetMs / frameDelayMs));
  const requestedDecodeFrames = Math.max(1, Math.ceil((options.decodeMs ?? DEFAULT_DECODE_MS) / frameDelayMs));
  const minimumDecodeFrames = 4 + Math.max(0, characterCount - 1);
  const steppedDecodeFrames = timeOffsetFrames === undefined ? minimumDecodeFrames : 4 + Math.max(0, characterCount - 1) * timeOffsetFrames;
  const decodeFrames = Math.max(requestedDecodeFrames, steppedDecodeFrames);
  const settleFrames = Math.max(1, Math.ceil((options.settleMs ?? DEFAULT_SETTLE_MS) / frameDelayMs));
  let characterIndex = 0;
  const lockFrames = characters.map((character) => {
    if (isFixedCharacter(character)) return 0;
    const progress = characterCount <= 1 ? 0 : characterIndex / (characterCount - 1);
    const lockFrame = timeOffsetFrames === undefined ? 3 + Math.round(progress * Math.max(0, decodeFrames - 4)) : 3 + characterIndex * timeOffsetFrames;
    characterIndex += 1;
    return Math.min(decodeFrames - 1, lockFrame);
  });
  return { text, frames: decodeFrames + settleFrames, lockFrames, frameDelayMs, decodeFrames, settleFrames };
}

export function renderScrambleGif(input: string, options: ScrambleRenderOptions = {}): Uint8Array {
  const plan = createScramblePlan(input, options);
  const cellSize = clampInt(options.cellSize ?? DEFAULT_CELL_SIZE, 2, 32);
  const maxWidth = clampInt(options.maxWidth ?? 900, 160, 2000);
  const canvasWidth = clampInt(options.canvasWidth ?? DEFAULT_CANVAS_WIDTH, 160, maxWidth);
  const canvasHeight = clampInt(options.canvasHeight ?? DEFAULT_CANVAS_HEIGHT, 120, 2000);
  const padding = cellSize;
  const lines = wrapText(plan.text, maxWidth, cellSize, padding);
  const contentWidth = Math.max(1, ...lines.map((line) => measureLine(line.characters, cellSize)));
  const width = Math.min(maxWidth, Math.max(canvasWidth, contentWidth + padding * 2));
  const contentHeight = lines.length * FONT_HEIGHT * cellSize + Math.max(0, lines.length - 1) * cellSize;
  const height = Math.max(canvasHeight, contentHeight + padding * 2);
  const maxBytes = clampInt(options.maxBytes ?? 2 * 1024 * 1024, 64 * 1024, 8 * 1024 * 1024);
  const palette = [TRANSPARENT, BLUE, CYAN, DARK_CYAN];
  const frameSize = width * height;
  if (frameSize * plan.frames > maxBytes * 32) throw new Error("动画尺寸过大，请缩短文字或降低画布尺寸");
  const output = new Uint8Array(Math.max(64 * 1024, frameSize * plan.frames * 2 + 8192));
  const writer = new GifWriter(output, width, height, { palette, loop: options.loopCount ?? 0 });
  const random = createRandom(options.seed ?? hashText(plan.text));
  const characters = segmentText(plan.text);
  const scrambleCharacters = normalizeCharacterPool(options.chars);

  for (let frame = 0; frame < plan.frames; frame += 1) {
    const indexed = new Uint8Array(frameSize);
    indexed.fill(0);
    const display = characters.map((character, index) => {
      if (isFixedCharacter(character)) return character;
      const locked = frame >= plan.lockFrames[index]!;
      if (locked) return character;
      return scrambleCharacters[Math.floor(random() * scrambleCharacters.length)]!;
    });
    drawText(indexed, width, height, display, lines, cellSize, frame, plan.lockFrames, random);
    writer.addFrame(0, 0, width, height, indexed as unknown as number[], {
      delay: Math.max(2, Math.round(plan.frameDelayMs / 10)),
      disposal: 2,
      transparent: 0,
    });
  }
  writer.end();
  const size = writer.getOutputBufferPosition();
  if (size > maxBytes) throw new Error(`GIF 过大，最多 ${Math.floor(maxBytes / 1024)} KiB`);
  return output.slice(0, size);
}

export function normalizeText(input: string): string {
  const text = input.replace(/\r\n?/g, "\n").trim();
  if (!text) throw new Error("文字不能为空");
  if (segmentText(text).length > MAX_TEXT_LENGTH) throw new Error(`文字过长，最多 ${MAX_TEXT_LENGTH} 个字符`);
  return text;
}

function applyDecorations(text: string, options: ScrambleRenderOptions): string {
  if (options.decorations === false) return text;
  const prefix = normalizeDecoration(options.prefix ?? DEFAULT_PREFIX, "头部");
  const suffix = normalizeDecoration(options.suffix ?? DEFAULT_SUFFIX, "尾部");
  return `${prefix}${text}${suffix}`;
}

function normalizeDecoration(value: string, label: string): string {
  if (value.includes("\n") || value.includes("\r")) throw new Error(`${label}装饰不能包含换行`);
  if (segmentText(value).length > MAX_DECORATION_LENGTH) throw new Error(`${label}装饰过长，最多 ${MAX_DECORATION_LENGTH} 个字符`);
  return value;
}

function drawText(
  pixels: Uint8Array,
  width: number,
  height: number,
  display: readonly string[],
  lines: readonly TextLine[],
  cell: number,
  frame: number,
  lockFrames: readonly number[],
  random: () => number,
): void {
  const contentHeight = lines.length * FONT_HEIGHT * cell + Math.max(0, lines.length - 1) * cell;
  const firstY = Math.floor((height - contentHeight) / 2);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex]!;
    const y = firstY + lineIndex * (FONT_HEIGHT + 1) * cell;
    const lineWidth = measureLine(line.characters, cell);
    let x = Math.floor((width - lineWidth) / 2);
    for (let column = 0; column < line.characters.length; column += 1) {
      const originalIndex = line.start + column;
      const character = display[originalIndex] ?? line.characters[column]!;
      if (!isFixedCharacter(character)) {
        const jitter = frame < lockFrames[originalIndex]! ? Math.round((random() - 0.5) * 4) : 0;
        drawGlyph(pixels, width, x + jitter, y, glyphFor(character), cell);
      }
      x += characterAdvance(character, cell);
    }
  }
}

function drawGlyph(pixels: Uint8Array, width: number, x: number, y: number, glyph: readonly string[], cell: number): void {
  const sourceWidth = FONT_WIDTH * cell;
  const glyphHeight = FONT_HEIGHT * cell;
  const maskWidth = glyphPixelWidth(cell);
  const sourceMask = new Uint8Array(sourceWidth * glyphHeight);
  for (let gy = 0; gy < FONT_HEIGHT; gy += 1) {
    const row = glyph[gy]!;
    for (let gx = 0; gx < FONT_WIDTH; gx += 1) {
      if (row[gx] !== "1") continue;
      for (let py = 0; py < cell; py += 1) for (let px = 0; px < cell; px += 1) sourceMask[(gy * cell + py) * sourceWidth + gx * cell + px] = 1;
    }
  }
  const mask = new Uint8Array(maskWidth * glyphHeight);
  for (let gy = 0; gy < glyphHeight; gy += 1) {
    for (let gx = 0; gx < maskWidth; gx += 1) {
      const sourceX = Math.min(sourceWidth - 1, Math.floor((gx * sourceWidth) / maskWidth));
      mask[gy * maskWidth + gx] = sourceMask[gy * sourceWidth + sourceX]!;
    }
  }
  const radius = Math.max(4, Math.round(cell * 2.5));
  for (let gy = 0; gy < glyphHeight; gy += 1) {
    for (let gx = 0; gx < maskWidth; gx += 1) {
      const index = gy * maskWidth + gx;
      if (mask[index]) {
        paint(pixels, width, x + gx, y + gy, 2);
        continue;
      }
      let near = false;
      for (let oy = -radius; oy <= radius && !near; oy += 1) {
        for (let ox = -radius; ox <= radius; ox += 1) {
          const nx = gx + ox;
          const ny = gy + oy;
          if (nx >= 0 && ny >= 0 && nx < maskWidth && ny < glyphHeight && mask[ny * maskWidth + nx]) {
            near = true;
            break;
          }
        }
      }
      if (near) paint(pixels, width, x + gx, y + gy, 1);
    }
  }
}

function paint(pixels: Uint8Array, width: number, x: number, y: number, color: number): void {
  if (x < 0 || y < 0 || x >= width) return;
  const height = pixels.length / width;
  if (y >= height) return;
  pixels[y * width + x] = color;
}

function wrapText(text: string, maxWidth: number, cell: number, padding: number): TextLine[] {
  const availableWidth = Math.max(1, maxWidth - padding * 2);
  const lines: TextLine[] = [];
  let sourceStart = 0;
  for (const sourceLine of text.split("\n")) {
    const sourceCharacters = segmentText(sourceLine);
    if (!sourceCharacters.length) {
      lines.push({ characters: [], start: sourceStart });
      sourceStart += 1;
      continue;
    }
    let offset = 0;
    while (offset < sourceCharacters.length) {
      const lineCharacters: string[] = [];
      const lineStart = offset;
      while (offset < sourceCharacters.length) {
        const character = sourceCharacters[offset]!;
        const candidate = [...lineCharacters, character];
        if (lineCharacters.length && measureLine(candidate, cell) > availableWidth) break;
        lineCharacters.push(character);
        offset += 1;
      }
      lines.push({ characters: lineCharacters, start: sourceStart + lineStart });
    }
    sourceStart += sourceCharacters.length + 1;
  }
  return lines;
}

function characterAdvance(character: string, cell: number): number {
  if (character === " ") return Math.max(SPACE_WIDTH * cell, LETTER_GAP);
  if (character === "\t") return Math.max(TAB_WIDTH * cell, LETTER_GAP);
  if (character === "\n") return 0;
  return glyphPixelWidth(cell) + LETTER_GAP;
}

function glyphPixelWidth(cell: number): number {
  return FONT_WIDTH * cell;
}

function measureLine(characters: readonly string[], cell: number): number {
  if (!characters.length) return 0;
  return characters.reduce((total, character) => total + characterAdvance(character, cell), 0) - LETTER_GAP;
}

/**
 * Split by user-perceived characters so CJK, emoji and combining marks each
 * occupy one fixed slot. Intl.Segmenter is available in supported Node
 * versions; Array.from remains a safe fallback for older runtimes.
 */
export function segmentText(text: string): string[] {
  const Segmenter = (
    Intl as typeof Intl & {
      Segmenter?: new (locales?: string | string[], options?: { granularity: "grapheme" }) => { segment(value: string): Iterable<{ segment: string }> };
    }
  ).Segmenter;
  if (Segmenter) return [...new Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map(({ segment }) => segment);
  return Array.from(text);
}

function isFixedCharacter(character: string): boolean {
  return character === " " || character === "\n" || character === "\t";
}

function normalizeCharacterPool(value: string | undefined): string[] {
  const characters = segmentText(value ?? SCRAMBLE_CHARACTERS).filter((character) => !isFixedCharacter(character));
  if (!characters.length) throw new Error("乱码字符池不能为空");
  return characters;
}

function clampInt(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, Math.round(value)));
}

function hashText(text: string): number {
  let hash = 2166136261;
  for (const character of text) hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619);
  return hash >>> 0;
}

function createRandom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = Math.imul(state ^ (state >>> 15), 1 | state);
    state ^= state + Math.imul(state ^ (state >>> 7), 61 | state);
    return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
  };
}
