import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { updateSnapshots } from "./update-top-repos.mjs";

const DEFAULT_PORT = 8787;

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml; charset=utf-8",
  ".ico": "image/x-icon"
};

const sendJson = (response, statusCode, payload) => {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(`${JSON.stringify(payload, null, 2)}\n`);
};

const sendText = (response, statusCode, text) => {
  response.writeHead(statusCode, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store"
  });
  response.end(text);
};

const resolveStaticPath = async (root, pathname) => {
  const decodedPath = decodeURIComponent(pathname);
  const requestedPath = decodedPath === "/" ? "/index.html" : decodedPath;
  const absolutePath = resolve(root, `.${requestedPath}`);
  const rootWithSeparator = root.endsWith(sep) ? root : `${root}${sep}`;

  if (absolutePath !== root && !absolutePath.startsWith(rootWithSeparator)) {
    return null;
  }

  const fileStat = await stat(absolutePath).catch(() => null);
  if (!fileStat?.isFile()) return null;
  return absolutePath;
};

export const createDevServer = ({
  root = resolve(fileURLToPath(new URL("..", import.meta.url))),
  updateSnapshots: runUpdateSnapshots = updateSnapshots,
  env = process.env
} = {}) => {
  const projectRoot = resolve(root);
  const htmlPath = join(projectRoot, "index.html");
  const dataPath = join(projectRoot, "data", "top-repos.json");

  return createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");

    if (url.pathname === "/api/refresh-top-repos") {
      if (request.method !== "POST") {
        sendJson(response, 405, { ok: false, message: "刷新接口只支持 POST" });
        return;
      }

      try {
        console.log(`[refresh] start ${new Date().toISOString()}`);
        const snapshot = await runUpdateSnapshots({ htmlPath, dataPath, env });
        console.log(`[refresh] success ${snapshot.layers[0]?.snapshotDate ?? ""}`);
        sendJson(response, 200, {
          ok: true,
          generatedAt: snapshot.generatedAt,
          snapshotDate: snapshot.layers[0]?.snapshotDate ?? "",
          layers: snapshot.layers.map((layer) => ({
            id: layer.id,
            fullName: layer.fullName,
            snapshotDate: layer.snapshotDate
          }))
        });
      } catch (error) {
        console.error(`[refresh] failed ${error?.message ?? "unknown error"}`);
        sendJson(response, 500, {
          ok: false,
          message: error?.message ?? "刷新失败"
        });
      }
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      sendText(response, 405, "Method Not Allowed");
      return;
    }

    const filePath = await resolveStaticPath(projectRoot, url.pathname);
    if (!filePath) {
      sendText(response, 404, "Not Found");
      return;
    }

    response.writeHead(200, {
      "Content-Type": contentTypes[extname(filePath).toLowerCase()] ?? "application/octet-stream",
      "Cache-Control": "no-store"
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    createReadStream(filePath).pipe(response);
  });
};

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const portArgIndex = process.argv.indexOf("--port");
  const port = portArgIndex > -1 ? Number(process.argv[portArgIndex + 1]) : DEFAULT_PORT;
  const server = createDevServer();

  server.listen(port, "127.0.0.1", () => {
    console.log(`Local refresh server: http://127.0.0.1:${port}/index.html`);
  });
}
