import { h, Schema, Service, type Context, type Session } from "koishi";

import { renderScrambleGif, segmentText, type ScrambleRenderOptions } from "./renderer.js";

export interface PrescriptGifConfig extends ScrambleRenderOptions {
  command: boolean;
  yesimbotTool: boolean;
  maxChars: number;
}

export const Config: Schema<PrescriptGifConfig> = Schema.object({
  command: Schema.boolean().default(true).description("启用 prescript 命令（含别名：指令、食指指令、scramble）"),
  yesimbotTool: Schema.boolean().default(true).description("检测到 YesImBot 时自动注册 prescript_gif 工具"),
  maxChars: Schema.natural().max(120).default(120).description("单次最大字符数"),
  chars: Schema.string().role("textarea").description("乱码字符池；留空使用默认的数字、字母和符号"),
  decorations: Schema.boolean().default(true).description("显示头尾装饰字符；默认显示 _文字._"),
  prefix: Schema.string().default("_").description("头部装饰字符（最多 16 个字符，不能换行）"),
  suffix: Schema.string().default("._").description("尾部装饰字符（最多 16 个字符，不能换行）"),
  timeOffsetMs: Schema.natural().max(1000).description("相邻字符开始解码的间隔（毫秒）"),
  cellSize: Schema.natural().min(2).max(32).default(2).description("像素字形单元大小"),
  frameDelayMs: Schema.natural().min(20).max(200).default(40).description("GIF 帧间隔"),
  decodeMs: Schema.natural().min(200).max(10000).default(2200).description("乱码解码时长"),
  settleMs: Schema.natural().min(200).max(5000).default(1200).description("最终稳定画面时长"),
  canvasWidth: Schema.natural().min(160).max(2000).default(675).description("默认画布宽度"),
  canvasHeight: Schema.natural().min(120).max(2000).default(270).description("默认画布高度"),
  maxWidth: Schema.natural().min(160).max(2000).default(900).description("最大图片宽度"),
  loopCount: Schema.number().min(0).max(65535).default(0).description("GIF 循环次数，0 为无限循环"),
  maxBytes: Schema.natural()
    .min(64 * 1024)
    .max(8 * 1024 * 1024)
    .default(2 * 1024 * 1024)
    .description("单张 GIF 最大体积"),
});

export interface PrescriptGifService {
  render(text: string, options?: Partial<ScrambleRenderOptions>): Uint8Array;
  send(session: Session, text: string, options?: Partial<ScrambleRenderOptions>): Promise<readonly string[]>;
}

declare module "koishi" {
  interface Context {
    prescriptGif: PrescriptGifService;
  }
}

type YesImBotLike = {
  agent?: {
    use(plugin: unknown): () => void;
  };
  resource?: {
    get(
      scope: AgentScope,
    ): Promise<{ artifacts?: { forTool(name: string): { put(bytes: Uint8Array, metadata: { mediaType: string; filename: string }): Promise<string> } } }>;
  };
};

type AgentScope = { channelId: string };

function toolJsonSchema(schema: Record<string, unknown>): Record<string | symbol, unknown> {
  return {
    [Symbol.for("vercel.ai.schema")]: true,
    _type: undefined,
    jsonSchema: schema,
    validate: undefined,
  };
}

export default class PrescriptGifPlugin extends Service<PrescriptGifConfig> implements PrescriptGifService {
  public static readonly name = "prescriptGif";
  public static readonly inject = { yesimbot: { required: false } };
  public static readonly Config = Config;
  public static readonly usage = [
    "生成《废墟图书馆》食指指令风格的像素乱码滚动解码 GIF 动图。",
    "",
    "- 聊天指令：`/prescript FOLLOW THE PRESCRIPT`（别名：`/指令`、`/食指指令`、`/scramble`）",
    "- 纯 TypeScript 渲染 GIF，无需 Puppeteer、Canvas 或 FFmpeg 外部依赖",
    "- 默认开启 `_文字._` 食指装饰风格，可在下方配置中关闭或自定义参数",
  ].join("\n");

  private disposeAgent?: () => void;

  public constructor(ctx: Context, config: PrescriptGifConfig) {
    super(ctx, "prescriptGif");
    this.config = Config(config ?? {});
    if (this.config.command) {
      ctx
        .command("prescript <text:text>", "生成食指指令风格的像素乱码滚动解码 GIF")
        .alias("指令", "食指指令", "scramble")
        .action(async ({ session }, text) => {
          if (!session || !text) return "用法：prescript <要显示的文字>";
          try {
            await this.send(session, text);
          } catch (error) {
            return error instanceof Error ? error.message : String(error);
          }
        });
    }
    if (this.config.yesimbotTool) {
      ctx.on("ready", () => this.registerYesImBot(ctx));
      ctx.on("dispose", () => this.disposeAgent?.());
    }
  }

  public render(text: string, options: Partial<ScrambleRenderOptions> = {}): Uint8Array {
    if (segmentText(text).length > this.config.maxChars) throw new Error(`文字过长，最多 ${this.config.maxChars} 个字符`);
    return renderScrambleGif(text, { ...this.config, ...options });
  }

  public async send(session: Session, text: string, options: Partial<ScrambleRenderOptions> = {}): Promise<readonly string[]> {
    const bytes = this.render(text, options);
    return session.send(h.image(`data:image/gif;base64,${Buffer.from(bytes).toString("base64")}`));
  }

  private registerYesImBot(ctx: Context): void {
    const yesimbot = (ctx as Context & { yesimbot?: YesImBotLike }).yesimbot;
    if (!yesimbot?.agent?.use) return;
    this.disposeAgent?.();
    this.disposeAgent = yesimbot.agent.use({
      name: "prescript-gif",
      setup: async (scope: AgentScope) => {
        const resources = await yesimbot.resource?.get(scope);
        return {
          name: "prescript-gif",
          extendTools: () => ({
            prescript_gif: {
              description: "把一段文字渲染成食指指令风格的像素乱码解码 GIF 并发送。只在确实需要这种特殊视觉效果时调用。",
              inputSchema: toolJsonSchema({
                type: "object",
                properties: { text: { type: "string", minLength: 1, maxLength: this.config.maxChars, description: "最终要显示的文字" } },
                required: ["text"],
                additionalProperties: false,
              }),
              execute: async (input: { text: string }) => {
                try {
                  const bytes = this.render(input.text);
                  const writer = resources?.artifacts?.forTool("prescript-gif");
                  if (!writer) return { ok: false, error: "YesImBot artifact service unavailable" };
                  const uri = await writer.put(bytes, { mediaType: "image/gif", filename: "prescript.gif" });
                  return { ok: true, uri, element: `<img src="${uri}"/>`, finalText: input.text };
                } catch (error) {
                  return { ok: false, error: error instanceof Error ? error.message : String(error) };
                }
              },
            },
          }),
          extendInstructions: () =>
            'prescript_gif 生成 artifact 图片。成功后必须用 send_message 的 element 模式发送返回的 <img src="artifact://..."/>；不要把 artifact URI 当普通文字发送，也不要重复生成。',
        };
      },
    });
  }
}

export { PrescriptGifPlugin };
export { createScramblePlan, renderScrambleGif, segmentText } from "./renderer.js";
export type { ScramblePlan, ScrambleRenderOptions } from "./renderer.js";
