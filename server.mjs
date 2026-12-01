import http from "node:http";
import { readFile } from "node:fs/promises";

const page = new URL("./index.html", import.meta.url);

const server = http.createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  if (path === "/api/status") {
    response.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    response.end(JSON.stringify({ status: "ok", time: new Date().toISOString() }));
    return;
  }
  if (path !== "/") {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(page);
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(body);
  } catch {
    response.writeHead(503).end("Mallen kunde inte laddas.");
  }
});

server.listen(Number(process.env.PORT || 3000), "0.0.0.0");
