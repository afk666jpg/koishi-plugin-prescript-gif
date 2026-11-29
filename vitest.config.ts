import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // Avoid Vite SSR CJS/ESM interop bug in @koishijs/loader during tests;
      // runtime plugin APIs (Context, Schema, Service, h) all come from @koishijs/core.
      koishi: "@koishijs/core",
    },
  },
  test: {
    include: ["tests/**/*.spec.ts"],
  },
});
