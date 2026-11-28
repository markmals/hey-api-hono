import type { UserConfig } from "tsdown";

/**
 * One ESM entry with bundled declarations. No CommonJS build: Node 22.12 and later load ESM from
 * CommonJS callers through `require(esm)`, and a single format cannot suffer the dual-package
 * hazard.
 */
const config: UserConfig = {
    entry: ["src/index.ts"],
    format: "esm",
    // No runtime assumptions: the library uses no Node, browser or other host APIs.
    platform: "neutral",
    target: "es2023",
    // tsconfig.json enables `isolatedDeclarations`, so Oxc emits the declarations without a
    // TypeScript compiler.
    dts: true,
};

export default config;
