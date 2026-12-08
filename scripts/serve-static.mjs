// Serves `out/` locally the way GitHub Pages does (base path, directory index, trailing-slash
// redirect, 404.html), for testing the static build:  npm run serve:static -- /<base-path>
import { createReadStream, existsSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";

const root = path.resolve("out");
const base = (process.env.NEXT_PUBLIC_BASE_PATH || process.argv[2] || "").trim();
const port = Number(process.env.PORT ?? 3200);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

function send(res, status, file) {
  res.writeHead(status, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" });
  createReadStream(file).pipe(res);
}

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    let p = decodeURIComponent(url.pathname);
    const notFound = () => (existsSync(path.join(root, "404.html")) ? send(res, 404, path.join(root, "404.html")) : res.writeHead(404).end());
    if (base) {
      if (p === base) return res.writeHead(301, { location: `${base}/${url.search}` }).end();
      if (!p.startsWith(`${base}/`)) return notFound();
      p = p.slice(base.length);
    }
    let file = path.join(root, p);
    if (!file.startsWith(root)) return res.writeHead(403).end();
    if (existsSync(file) && statSync(file).isDirectory()) {
      if (!p.endsWith("/")) return res.writeHead(301, { location: `${base}${p}/${url.search}` }).end();
      file = path.join(file, "index.html");
    }
    if (!existsSync(file) && existsSync(`${file}.html`)) file = `${file}.html`;
    if (!existsSync(file)) return notFound();
    send(res, 200, file);
  })
  .listen(port, "127.0.0.1", () => console.log(`Static site: http://localhost:${port}${base}/`));
