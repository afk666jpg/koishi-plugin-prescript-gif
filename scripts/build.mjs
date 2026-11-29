import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import esbuild from "esbuild";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(rootDir, "lib");

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

await esbuild.build({
  entryPoints: [path.join(rootDir, "src", "index.ts")],
  bundle: true,
  platform: "node",
  target: "node20",
  external: ["koishi", "omggif"],
  format: "cjs",
  outfile: path.join(outDir, "index.cjs"),
});

const tscPath = path.join(rootDir, "node_modules", "typescript", "bin", "tsc");
execFileSync(process.execPath, [tscPath, "--project", path.join(rootDir, "tsconfig.json"), "--emitDeclarationOnly"], {
  cwd: rootDir,
  stdio: "inherit",
});
