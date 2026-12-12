import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const SNAPSHOT_PATH = path.join(__dirname, "data", "snapshot.json");
const WORKER_ORIGIN = "https://vamsys-tdz.koeifreak.workers.dev";
const PORT = Number(process.env.PORT || 4173);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://localhost:${PORT}`);

  // 1. Live telemetry proxy from Cloudflare Worker (with graceful snapshot fallback)
  if (req.method === "GET" && url.pathname === "/api/fleet") {
    try {
      const upstream = await fetch(`${WORKER_ORIGIN}/aog?format=json`, {
        headers: { "User-Agent": "IJV-OCC-UI/1.0" },
        signal: AbortSignal.timeout(9000),
      });
      if (!upstream.ok) throw new Error(`Worker HTTP ${upstream.status}`);
      const data = await upstream.json();
      return sendJson(res, 200, { ...data, _source: "live" });
    } catch (err) {
      if (fs.existsSync(SNAPSHOT_PATH)) {
        const snap = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, "utf8"));
        return sendJson(res, 200, {
          ...snap,
          _source: "snapshot",
          _fallbackReason: err.message,
        });
      }
      return sendJson(res, 502, { error: `Failed to reach Worker: ${err.message}` });
    }
  }

  // 2. Local offline snapshot
  if (req.method === "GET" && url.pathname === "/api/snapshot") {
    if (!fs.existsSync(SNAPSHOT_PATH)) {
      return sendJson(res, 404, { error: "Snapshot not found" });
    }
    const snap = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, "utf8"));
    return sendJson(res, 200, { ...snap, _source: "snapshot" });
  }

  // 3. Optional Live Worker POST proxy (only used when user explicitly selects Live R/W mode)
  if (req.method === "POST" && url.pathname.startsWith("/api/worker/")) {
    const targetPath = url.pathname.slice("/api/worker".length) + url.search;
    try {
      const upstream = await fetch(`${WORKER_ORIGIN}${targetPath}`, {
        method: "POST",
        headers: { "User-Agent": "IJV-OCC-UI/1.0" },
        signal: AbortSignal.timeout(15000),
      });
      const text = await upstream.text();
      res.writeHead(upstream.status, {
        "Content-Type": upstream.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      });
      return res.end(text);
    } catch (err) {
      return sendJson(res, 502, { error: err.message });
    }
  }

  // 4. Static files from public/
  let relPath = url.pathname === "/" ? "/index.html" : url.pathname;
  if (relPath === "/aog" || relPath === "/maintenance") relPath = "/index.html";
  const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(PUBLIC_DIR, safePath);

  if (filePath.startsWith(PUBLIC_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    return fs.createReadStream(filePath).pipe(res);
  }

  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`IJV Fleet Dispatch UI running at http://127.0.0.1:${PORT}`);
});
