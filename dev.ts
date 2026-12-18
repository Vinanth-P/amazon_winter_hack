import { init, handler } from "./api";
import { createServer } from "node:http";
import { createServer as vite } from "vite";
await init();
const app = await vite({
  cacheDir: "node_modules/.vite-dispatch" + (process.env.PORT || ""),
  server: {
    middlewareMode: true,
    hmr: process.env.PORT ? { port: Number(process.env.PORT) + 20000 } : false,
  },
});
createServer(async (req, res) => {
  if (!req.url?.startsWith("/api/")) return app.middlewares(req, res);
  let body = "";
  for await (const chunk of req) body += chunk;
  const out = await handler({
    path: req.url.slice(4),
    httpMethod: req.method,
    headers: req.headers as Record<string, string | undefined>,
    body,
  });
  res.writeHead(out.statusCode, out.headers);
  res.end(out.body);
}).listen(Number(process.env.PORT || 5178), "127.0.0.1", () =>
  console.log("http://127.0.0.1:" + (process.env.PORT || 5178)),
);
