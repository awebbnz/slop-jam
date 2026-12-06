# Determinism spike (T7)

Proves a whole-number sim loop (seeded mulberry32, integer sqrt, basis-point damage,
24 units, 1800 ticks, FNV-1a hash, `Number.isInteger` asserted on all state every tick)
yields bit-identical hashes in Node and Chromium for seeds 1..50.

Run: `node spikes/determinism/run-browser.mjs` (needs global Playwright; Firefox/WebKit
are tried and reported "not available" if not installed). `node spikes/determinism/run-node.mjs`
prints the Node hashes as JSON. Exit code 1 on any mismatch.

Result: Chromium MATCH on all 50 seeds; 50 distinct hashes; units die in every seed.
Firefox and WebKit not installed here.

Pattern for the real harness: keep the sim as a plain ES module with no DOM imports.
In the browser test, read its source, `page.addScriptTag({type:'module', content: src +
'\nwindow.runSim = runSim;'})`, wait for the global, then `page.evaluate` a batch of seeds
and compare to the Node results. For a multi-file TS sim, bundle it first (e.g. Vite/esbuild
to one ESM file) and inject the bundle the same way. Note: ESM `import 'playwright'` ignores
NODE_PATH; use `createRequire` if Playwright is installed globally.
