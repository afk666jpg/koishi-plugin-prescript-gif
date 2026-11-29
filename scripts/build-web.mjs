import path from "node:path";
import { fileURLToPath } from "node:url";

import esbuild from "esbuild";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const docsDir = path.join(rootDir, "docs");

const shared = {
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["es2020"],
  minify: true,
};

await esbuild.build({
  ...shared,
  entryPoints: [path.join(rootDir, "web", "app.ts")],
  outfile: path.join(docsDir, "app.js"),
});

await esbuild.build({
  ...shared,
  entryPoints: [path.join(rootDir, "web", "worker.ts")],
  outfile: path.join(docsDir, "worker.js"),
});
