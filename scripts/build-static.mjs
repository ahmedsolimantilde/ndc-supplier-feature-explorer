// Static export for GitHub Pages: `out/` with no server, data loaded from public/data at runtime.
//   NEXT_PUBLIC_BASE_PATH=/<repo-name> npm run build:static
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const base = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").trim();
if (base && (!base.startsWith("/") || base.endsWith("/"))) {
  console.error(`NEXT_PUBLIC_BASE_PATH must start with "/" and not end with "/" (got "${base}").`);
  process.exit(1);
}

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const result = spawnSync(process.execPath, [next, "build"], {
  stdio: "inherit",
  env: { ...process.env, STATIC_EXPORT: "1", NEXT_PUBLIC_STATIC_EXPORT: "1", NEXT_PUBLIC_BASE_PATH: base },
});
process.exit(result.status ?? 1);
