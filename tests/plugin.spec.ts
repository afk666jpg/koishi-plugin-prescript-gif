import { Context, type Session } from "koishi";
import { describe, expect, it, vi } from "vitest";

import PrescriptGifPlugin from "../src/index.js";

describe("PrescriptGifPlugin", () => {
  it("registers service, commands, aliases, renders GIF89a, enforces maxChars, and stops cleanly", async () => {
    const ctx = new Context();
    ctx.plugin(PrescriptGifPlugin, {
      maxChars: 10,
      decodeMs: 200,
      settleMs: 200,
    });

    await ctx.start();
    try {
      expect(ctx.prescriptGif).toBeDefined();
      expect(typeof ctx.prescriptGif.render).toBe("function");
      expect(typeof ctx.prescriptGif.send).toBe("function");

      const command = ctx.$commander.get("prescript");
      expect(command).toBeDefined();
      expect(ctx.$commander.resolve("指令")).toBe(command);
      expect(ctx.$commander.resolve("食指指令")).toBe(command);
      expect(ctx.$commander.resolve("scramble")).toBe(command);

      const bytes = ctx.prescriptGif.render("CLEAR");
      expect(Buffer.from(bytes.subarray(0, 6)).toString()).toBe("GIF89a");

      expect(() => ctx.prescriptGif.render("12345678901")).toThrow("文字过长，最多 10 个字符");

      const send = vi.fn(async () => ["msg-1"]);
      const fakeSession = { send } as unknown as Session;
      const result = await ctx.prescriptGif.send(fakeSession, "CLEAR");
      expect(result).toEqual(["msg-1"]);
      expect(send).toHaveBeenCalledTimes(1);
      const sentArg = String(send.mock.calls[0]?.[0] ?? "");
      expect(sentArg).toContain("data:image/gif;base64,");
    } finally {
      await ctx.stop();
    }
  });
});
