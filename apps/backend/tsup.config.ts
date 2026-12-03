import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/scripts/create-tenant.ts"],
  format: ["esm"],
  target: "node20",
  platform: "node",
  sourcemap: true,
  clean: true,
  // Bundle workspace sources; keep Prisma, native modules, and runtime TypeScript external.
  noExternal: ["@verity/shared", "@verity/db"],
  external: ["@prisma/client", ".prisma/client", "typescript", "canvas", "onnxruntime-node"],
  loader: { ".json": "json" },
});
