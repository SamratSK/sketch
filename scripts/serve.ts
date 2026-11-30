// Serves dist/ locally: http://localhost:3000
import { join, resolve, sep } from "node:path";

const root = resolve("dist");

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  hostname: "localhost",
  async fetch(request) {
    let path: string;
    try {
      path = decodeURIComponent(new URL(request.url).pathname);
    } catch {
      return new Response("bad request", { status: 400 });
    }
    const target = resolve(join(root, path.endsWith("/") ? path + "index.html" : path));
    if (!target.startsWith(root + sep)) return new Response("not found", { status: 404 });
    const file = Bun.file(target);
    return (await file.exists()) ? new Response(file) : new Response("not found", { status: 404 });
  },
});

console.log(`serving on ${server.url}`);
