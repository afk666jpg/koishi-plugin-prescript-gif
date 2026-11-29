import { GifReader } from "omggif";
import { describe, expect, it } from "vitest";

import { glyphFor, SCRAMBLE_CHARACTERS } from "../src/font.js";
import { createScramblePlan, renderScrambleGif, segmentText } from "../src/renderer.js";

function glyphBounds(glyph: readonly string[]): { minX: number; minY: number; maxX: number; maxY: number } {
  const pixels = glyph.flatMap((row, y) => [...row].map((value, x) => (value === "1" ? [x, y] : undefined))).filter(Boolean) as Array<[number, number]>;
  return {
    minX: Math.min(...pixels.map(([x]) => x)),
    minY: Math.min(...pixels.map(([, y]) => y)),
    maxX: Math.max(...pixels.map(([x]) => x)),
    maxY: Math.max(...pixels.map(([, y]) => y)),
  };
}

function glyphIsConnected(glyph: readonly string[], allowCorners = false): boolean {
  const pixels = new Set<string>();
  for (let y = 0; y < glyph.length; y += 1) {
    for (let x = 0; x < glyph[y]!.length; x += 1) {
      if (glyph[y]![x] === "1") pixels.add(`${x},${y}`);
    }
  }
  const first = pixels.values().next().value as string | undefined;
  if (!first) return false;
  const queue = [first];
  const visited = new Set([first]);
  while (queue.length) {
    const current = queue.shift()!;
    const [x, y] = current.split(",").map(Number);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      ...(allowCorners
        ? [
            [1, 1],
            [1, -1],
            [-1, 1],
            [-1, -1],
          ]
        : []),
    ]) {
      const next = `${x + dx},${y + dy}`;
      if (pixels.has(next) && !visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited.size === pixels.size;
}

function glyphIsHorizontallyMirrored(glyph: readonly string[]): boolean {
  for (let y = 0; y < glyph.length; y += 1) {
    for (let x = 3; x <= 36; x += 1) {
      if (glyph[y]![x] !== glyph[y]![39 - x]) return false;
    }
  }
  return true;
}

function glyphHasEmptyRect(glyph: readonly string[], x0: number, y0: number, x1: number, y1: number): boolean {
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) if (glyph[y]![x] !== "0") return false;
  return true;
}

describe("text scramble renderer", () => {
  it("creates a deterministic lock plan and locks every final character", () => {
    const first = createScramblePlan("FOLLOW THE PRESCRIPT", { seed: 42 });
    const second = createScramblePlan("FOLLOW THE PRESCRIPT", { seed: 42 });
    expect(first).toEqual(second);
    expect(first.lockFrames).toHaveLength([...first.text].length);
    expect(first.frames).toBe(first.decodeFrames + first.settleFrames);
    const visibleLocks = first.lockFrames.filter((_, index) => first.text[index] !== " ");
    expect(visibleLocks).toEqual([...visibleLocks].sort((left, right) => left - right));
  });

  it("adds the default command decorations and allows disabling them", () => {
    expect(createScramblePlan("CLEAR").text).toBe("_CLEAR._");
    expect(createScramblePlan("CLEAR", { decorations: false }).text).toBe("CLEAR");
    expect(createScramblePlan("CLEAR", { prefix: "[", suffix: "]" }).text).toBe("[CLEAR]");
  });

  it("has dedicated glyphs for decoration characters", () => {
    expect(SCRAMBLE_CHARACTERS).toContain("_");
    expect(SCRAMBLE_CHARACTERS).toContain("*");
    expect(glyphBounds(glyphFor("_"))).toMatchObject({ minY: 43, maxY: 49 });
    expect(glyphFor("*")).not.toEqual(glyphFor("?"));
  });

  it("keeps Y and Z inside the shared glyph box", () => {
    expect(glyphBounds(glyphFor("Y"))).toEqual({ minX: 3, minY: 3, maxX: 36, maxY: 49 });
    expect(glyphBounds(glyphFor("Z"))).toEqual({ minX: 3, minY: 3, maxX: 36, maxY: 49 });
  });

  it("keeps the stepped diagonal family inside one connected glyph box", () => {
    for (const character of "NKMVXYZ23<>") {
      const bounds = glyphBounds(glyphFor(character));
      expect(bounds).toMatchObject({ minX: expect.any(Number), minY: expect.any(Number), maxX: expect.any(Number), maxY: expect.any(Number) });
      expect(bounds.minX).toBeGreaterThanOrEqual(3);
      expect(bounds.minY).toBeGreaterThanOrEqual(3);
      expect(bounds.maxX).toBeLessThanOrEqual(36);
      expect(bounds.maxY).toBeLessThanOrEqual(49);
      expect(glyphIsConnected(glyphFor(character))).toBe(true);
    }
  });

  it("keeps R's calibrated bowl and square lower stems", () => {
    const glyph = glyphFor("R");
    expect(glyphBounds(glyph)).toEqual({ minX: 3, minY: 3, maxX: 36, maxY: 49 });
    expect(
      glyph.slice(43, 50).every((row) =>
        row
          .slice(3, 24)
          .split("")
          .every((value, index) => (index < 7 ? value === "1" : value === "0")),
      ),
    ).toBe(true);
    expect(
      glyph.slice(43, 50).every((row) =>
        row
          .slice(30, 37)
          .split("")
          .every((value) => value === "1"),
      ),
    ).toBe(true);
    expect(
      glyph[42]!
        .slice(10, 30)
        .split("")
        .every((value) => value === "0"),
    ).toBe(true);
  });

  it("keeps M and W balanced around the shared glyph center", () => {
    expect(glyphIsHorizontallyMirrored(glyphFor("M"))).toBe(true);
    expect(glyphHasEmptyRect(glyphFor("M"), 19, 10, 20, 20)).toBe(true);
    const w = glyphFor("W");
    expect(glyphIsHorizontallyMirrored(w)).toBe(true);
    expect(glyphIsConnected(w)).toBe(true);
    expect(glyphHasEmptyRect(w, 10, 3, 29, 22)).toBe(true);
    // W must retain two feet, unlike V/Y's single central foot.
    expect(w[49]!.match(/1+/g)?.map((run) => run.length)).toEqual([7, 7]);
    expect(glyphHasEmptyRect(w, 17, 43, 22, 49)).toBe(true);
  });

  it("keeps B's upper bowl smaller than its lower bowl", () => {
    const b = glyphFor("B");
    const eight = glyphFor("8");
    expect(glyphHasEmptyRect(b, 31, 10, 36, 21)).toBe(true);
    expect(glyphHasEmptyRect(b, 31, 30, 36, 42)).toBe(false);
    expect(glyphHasEmptyRect(eight, 31, 10, 36, 21)).toBe(false);
  });

  it("keeps reference 7's top bar and descending right-to-left stem", () => {
    const seven = glyphFor("7");
    expect(seven[3]!.slice(3, 37)).toBe("1".repeat(34));
    expect(seven[15]!.indexOf("1")).toBeGreaterThan(seven[45]!.indexOf("1"));
    expect(glyphHasEmptyRect(seven, 3, 15, 12, 49)).toBe(true);
    // Reference 7 joins cyan blocks at corners; the outline connects their
    // rendered silhouette. Geometric glyphs above still require edge joins.
    expect(glyphIsConnected(seven, true)).toBe(true);
    const reader = new GifReader(Buffer.from(renderScrambleGif("7", { decorations: false, seed: 7 })));
    const rgba = Buffer.alloc(reader.width * reader.height * 4);
    reader.decodeAndBlitFrameRGBA(reader.numFrames() - 1, rgba);
    const silhouette = Array.from({ length: reader.height }, (_, y) =>
      Array.from({ length: reader.width }, (_, x) => (rgba[(y * reader.width + x) * 4 + 3] ? "1" : "0")).join(""),
    );
    expect(glyphIsConnected(silhouette)).toBe(true);
    const bounds = glyphBounds(silhouette);
    expect(bounds.minX).toBeGreaterThan(0);
    expect(bounds.maxX).toBeLessThan(reader.width - 1);
    expect(bounds.minY).toBeGreaterThan(0);
    expect(bounds.maxY).toBeLessThan(reader.height - 1);
  });

  it("uses the lighter geometric weight for the remaining digits", () => {
    for (const character of "0145689") {
      expect(glyphIsConnected(glyphFor(character))).toBe(true);
      expect(glyphBounds(glyphFor(character))).toMatchObject({
        minX: expect.any(Number),
        minY: expect.any(Number),
        maxX: expect.any(Number),
        maxY: expect.any(Number),
      });
    }
    expect(glyphHasEmptyRect(glyphFor("6"), 10, 10, 29, 21)).toBe(true);
    expect(glyphHasEmptyRect(glyphFor("8"), 10, 10, 29, 21)).toBe(true);
    expect(glyphHasEmptyRect(glyphFor("8"), 10, 30, 29, 42)).toBe(true);
    expect(glyphHasEmptyRect(glyphFor("9"), 10, 30, 29, 42)).toBe(true);
  });

  it("leaves a visible word space beside the fixed glyph slot", () => {
    const bytes = renderScrambleGif("A A", {
      decorations: false,
      seed: 11,
      frameDelayMs: 40,
      decodeMs: 240,
      settleMs: 200,
      canvasWidth: 160,
      canvasHeight: 160,
    });
    const reader = new GifReader(Buffer.from(bytes));
    expect(reader.width).toBeGreaterThan(180);
  });

  it("writes a multi-frame GIF with the reference palette", () => {
    const bytes = renderScrambleGif("FOLLOW THE PRESCRIPT", { seed: 7, frameDelayMs: 40 });
    expect(Buffer.from(bytes.subarray(0, 6)).toString()).toBe("GIF89a");
    const reader = new GifReader(Buffer.from(bytes));
    expect(reader.numFrames()).toBeGreaterThan(10);
    expect(reader.width).toBeGreaterThan(200);
    expect(reader.height).toBeGreaterThan(50);
    expect(reader.frameInfo(0).transparent_index).toBe(0);
    expect(bytes).toContain(0x1f);
    expect(bytes).toContain(0x6e);
    expect(bytes).toContain(0xf1);
  });

  it("rejects empty and oversized text", () => {
    expect(() => createScramblePlan("   ")).toThrow("文字不能为空");
    expect(() => createScramblePlan("x".repeat(121))).toThrow("文字过长");
    expect(createScramblePlan("x".repeat(120)).text).toHaveLength(123);
    expect(() => createScramblePlan("CLEAR", { prefix: "a\nb" })).toThrow("不能包含换行");
    expect(() => createScramblePlan("CLEAR", { suffix: "x".repeat(17) })).toThrow("装饰过长");
  });

  it("keeps grapheme clusters in one fixed slot", () => {
    expect(segmentText("A汉🙂e\u0301B")).toEqual(["A", "汉", "🙂", "e\u0301", "B"]);
    const plan = createScramblePlan("A汉🙂e\u0301B", { decorations: false, frameDelayMs: 40, decodeMs: 640, timeOffsetMs: 80 });
    expect(plan.lockFrames).toEqual([3, 5, 7, 9, 11]);
  });

  it("accepts a custom ScrambleText-style character pool", () => {
    const bytes = renderScrambleGif("解码", { chars: "解码01", seed: 3, frameDelayMs: 40, decodeMs: 240, settleMs: 200 });
    const reader = new GifReader(Buffer.from(bytes));
    expect(reader.numFrames()).toBeGreaterThan(5);
  });

  it("keeps P's stem at the same baseline as the other calibrated capitals", () => {
    const bytes = renderScrambleGif("BAP", {
      decorations: false,
      seed: 5,
      frameDelayMs: 40,
      decodeMs: 240,
      settleMs: 200,
      canvasWidth: 300,
      canvasHeight: 160,
    });
    const reader = new GifReader(Buffer.from(bytes));
    const rgba = Buffer.alloc(reader.width * reader.height * 4);
    reader.decodeAndBlitFrameRGBA(reader.numFrames() - 1, rgba);
    const boxes = [0, 1, 2].map((slot) => {
      const x0 = Math.floor((reader.width - 238) / 2) + slot * 80;
      const rows: number[] = [];
      for (let y = 0; y < reader.height; y += 1) {
        for (let x = x0; x < x0 + 78; x += 1) {
          if (rgba[(y * reader.width + x) * 4 + 3] !== 0) {
            rows.push(y);
            break;
          }
        }
      }
      return [rows[0], rows.at(-1)];
    });
    expect(boxes[2]).toEqual(boxes[0]);
    expect(boxes[2]).toEqual(boxes[1]);
  });
});
