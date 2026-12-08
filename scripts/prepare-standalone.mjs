// Copies static assets next to the standalone server (as the Dockerfile does), so that
// `node .next/standalone/server.js` serves the complete app locally and in e2e tests.
// See node_modules/next/dist/docs/app/api-reference/config/next-config-js/output.md
import { cpSync, existsSync, rmSync } from "node:fs";

const standalone = ".next/standalone";
if (!existsSync(`${standalone}/server.js`)) {
  console.error("No standalone build found. Run `npm run build` first.");
  process.exit(1);
}
rmSync(`${standalone}/.next/static`, { recursive: true, force: true });
cpSync(".next/static", `${standalone}/.next/static`, { recursive: true });
if (existsSync("public")) cpSync("public", `${standalone}/public`, { recursive: true });
// Never ship local env files with the server bundle.
for (const f of [".env", ".env.local", ".env.production", ".env.production.local"]) rmSync(`${standalone}/${f}`, { force: true });
console.log("Standalone server prepared in .next/standalone");
