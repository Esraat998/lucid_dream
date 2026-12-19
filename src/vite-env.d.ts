// Required, not optional. tanvir-engine's source reads `import.meta.env.DEV` to gate its dev tooling.
// tanvir-engine ships its own `src/env.d.ts` declaring it, but a consumer's `include: ["src"]` never
// reaches inside node_modules — without this reference `tsc` fails with
// `TS2339: Property 'env' does not exist on type 'ImportMeta'`.
/// <reference types="vite/client" />
