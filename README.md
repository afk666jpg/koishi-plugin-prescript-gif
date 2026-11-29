# koishi-plugin-prescript-gif

> Index Prescript-style pixel text-scramble decoding GIF generator for Koishi — pure TypeScript rendering with zero browser, Canvas, or FFmpeg dependencies.

[![npm version](https://img.shields.io/npm/v/koishi-plugin-prescript-gif.svg)](https://www.npmjs.com/package/koishi-plugin-prescript-gif)
[![Koishi](https://img.shields.io/badge/Koishi-v4.18%2B-blueviolet.svg)](https://koishi.chat/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

为 [Koishi](https://koishi.chat/) 打造的**《废墟图书馆》食指指令（Index Prescript）风格像素乱码滚动解码 GIF 插件**。输入任意英文短语或指令文字，即可生成一段先以随机像素字符高速跳动扰动、随后逐字锁定为目标文本的透明背景像素动图。

- 在线网页版（浏览器纯本地生成，无需安装）：https://afk666jpg.github.io/koishi-plugin-prescript-gif/

---

## 效果预览

| 默认单行效果（`/prescript CLEAR`） | 多行指令效果（`/prescript FOLLOW THE\nPRESCRIPT`） |
| :---: | :---: |
| ![CLEAR 效果预览](https://raw.githubusercontent.com/afk666jpg/koishi-plugin-prescript-gif/main/docs/demo-clear.gif) | ![FOLLOW THE PRESCRIPT 效果预览](https://raw.githubusercontent.com/afk666jpg/koishi-plugin-prescript-gif/main/docs/demo-prescript.gif) |

> 注：输出动图为**透明背景**，浅色与深色聊天窗口下都能自然融合（在白底气泡中呈现最接近原版指令弹窗的观感）。

---

## 特性亮点

- **纯本地零外部渲染依赖**：基于纯 TypeScript 与轻量级 `omggif` 逐帧编码 GIF89a，**无需 Puppeteer、Chromium、Skia/Canvas、FFmpeg 或安装任何系统字体**，开箱即用、内存占用低。
- **还原食指指令视觉**：采用 `#95FFFF` 青色高亮填充 + `#1F6EF1` 粗像素描边 + `39×52` 校准点阵字形，默认自动包裹 `_文字._` 食指装饰符。
- **高度可调的动画参数**：支持自定义乱码字符池、解码时长、尾帧停留时间、相邻字符解锁间隔、画布尺寸、像素缩放倍率、循环次数与文件大小上限。
- **完整 Koishi 服务与可选 Agent 工具联动**：除聊天指令外，同时注册 `ctx.prescriptGif` 服务供其他插件调用；检测到 `yesimbot` 时还会自动注册 `prescript_gif` 工具。

---

## 安装方法

### 方式一：通过 Koishi 插件市场安装（推荐）

在 Koishi 控制台打开 **插件市场**，搜索 `prescript-gif`（或 `koishi-plugin-prescript-gif`），点击安装并启用即可。

### 方式二：命令行安装

在你的 Koishi 项目根目录下执行：

```bash
npm i koishi-plugin-prescript-gif
# 或使用 yarn / pnpm
yarn add koishi-plugin-prescript-gif
```

---

## 使用方法

### 1. 聊天指令

启用插件后，在任意已接入的聊天平台发送以下命令（支持斜杠前缀或配置中的自定义前缀）：

```text
/prescript FOLLOW THE PRESCRIPT
/指令 CLEAR
/食指指令 READY
/scramble HELLO WORLD
```

- 默认命令名为 `prescript`，内置别名：`指令`、`食指指令`、`scramble`。
- 输入文本支持多行换行（超宽时也会按 `maxWidth` 自动换行居中排布）。

### 2. 在其他 Koishi 插件中调用服务

```ts
import { Context } from 'koishi'
import {} from 'koishi-plugin-prescript-gif'

export const inject = ['prescriptGif']

export function apply(ctx: Context) {
  ctx.command('mission <text:text>').action(async ({ session }, text) => {
    if (!session || !text) return
    // 直接生成并向当前会话发送 GIF 图片消息
    await ctx.prescriptGif.send(session, text, {
      decorations: true,
      decodeMs: 2200,
      settleMs: 1200,
    })

    // 或只获取原始 GIF 二进制字节 (Uint8Array)
    const gifBytes = ctx.prescriptGif.render(text)
    return `生成完成，共 ${gifBytes.byteLength} 字节`
  })
}
```

### 3. 作为独立渲染库调用

插件同时导出了底层纯渲染函数 `renderScrambleGif` 与时间线规划函数 `createScramblePlan`，可在非 Koishi 环境下直接生成 GIF：

```ts
import fs from 'node:fs'
import { renderScrambleGif } from 'koishi-plugin-prescript-gif'

const bytes = renderScrambleGif('FOLLOW THE PRESCRIPT', {
  seed: 42,
  decorations: true,
  frameDelayMs: 40,
  decodeMs: 2200,
  settleMs: 1200,
})

fs.writeFileSync('prescript.gif', bytes)
```

### 4. YesImBot 自动工具联动

如果环境中同时运行了 `yesimbot` 插件且配置 `yesimbotTool` 为开启状态（默认开启），本插件会在启动就绪后自动向 YesImBot 注册 `prescript_gif` 工具，使 AI 能够按需生成食指指令风格动图并作为图片资源发送。

---

## 配置项一览

| 配置项 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `command` | `boolean` | `true` | 是否注册 `prescript` 聊天命令（含别名 `指令`、`食指指令`、`scramble`） |
| `yesimbotTool` | `boolean` | `true` | 检测到 `yesimbot` 服务时是否自动注册 `prescript_gif` 工具 |
| `maxChars` | `number` | `120` | 单次输入允许的最大字符数（上限 `120`） |
| `chars` | `string` | 内置字符池 | 乱码扰动字符池；留空则使用默认字符池 `A-Z0-9#@%&+-*/<>[]{}=!?_` |
| `decorations` | `boolean` | `true` | 是否自动添加头尾装饰符（默认生成 `_文字._`） |
| `prefix` | `string` | `"_"` | 头部装饰字符（开启 `decorations` 时生效，最多 16 字符，不可换行） |
| `suffix` | `string` | `"._"` | 尾部装饰字符（开启 `decorations` 时生效，最多 16 字符，不可换行） |
| `timeOffsetMs` | `number` | 均分分布 | 相邻字符开始解码锁定的时间间隔（毫秒，上限 `1000`）；留空时按 `decodeMs` 均匀分布 |
| `cellSize` | `number` | `2` | 像素字形逻辑单元倍率（`2`–`32`）；默认 `2` 对应单个 `78×104 px` 字符框 |
| `frameDelayMs` | `number` | `40` | GIF 每帧间隔时长（`20`–`200` ms） |
| `decodeMs` | `number` | `2200` | 乱码滚动解码阶段总时长（`200`–`10000` ms） |
| `settleMs` | `number` | `1200` | 全部解锁后的稳定展示尾帧时长（`200`–`5000` ms） |
| `canvasWidth` | `number` | `675` | 默认画布宽度（`160`–`2000` px，文字更宽时自动扩展至 `maxWidth`） |
| `canvasHeight` | `number` | `270` | 默认画布高度（`120`–`2000` px，多行换行后自动增高） |
| `maxWidth` | `number` | `900` | 允许的最大图片宽度（`160`–`2000` px），超过后自动折行 |
| `loopCount` | `number` | `0` | GIF 循环次数（`0`–`65535`），`0` 表示无限循环 |
| `maxBytes` | `number` | `2097152`（2 MiB） | 单张 GIF 允许的最大体积（`64 KiB`–`8 MiB`），超限会抛出提示 |

---

## 字符与视觉说明

- **内置像素字形覆盖**：内置 `39×52` 网格位图字形涵盖英文字母（输入会自动映射为大写以匹配风格）、数字 `0–9` 及常用标点符号（`.`、`,`、`:`、`;`、`!`、`?`、`-`、`_`、`*`、`/`、`+`、`=`、`#`、`@`、`%`、`&`、`<>`、`[]`、`{}`、`()` 等）。
- **Unicode 字符分槽**：基于 `Intl.Segmenter` 按人类感知字素（grapheme cluster）拆分动画槽位，传入中文、Emoji 或组合变音符不会被拆成半个乱码；若某个最终字符暂无内置字模，将回退显示为同风格的 `?` 像素轮廓。
- **配色与背景**：调色板固定为 `[透明底, #1F6EF1 描边, #95FFFF 主填充, #5BDFE7 暗青辅助]`。在白底聊天窗口下呈现经典的食指指令发光青蓝文字效果，在暗色主题下也会因为高亮青色与蓝色外描边保持清晰锐利的像素边缘。

---

## 开源协议与致谢

- 本项目基于 [MIT License](./LICENSE) 开源。
- 仓库中包含用于参考字体授权说明归档的 [NOTICE-DejaVu.txt](./NOTICE-DejaVu.txt)。
- GIF 编码核心使用 [`omggif`](https://github.com/deanm/omggif)。
