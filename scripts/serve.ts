// Serves dist/ locally: http://localhost:3000
import { join, resolve, sep } from "node:path";

/** A file from `root`; a path with no extension is a page route and gets the page. */
export async function respond(root: string, request: Request): Promise<Response> {
  const folder = resolve(root);
  let path: string;
  try {
    path = decodeURIComponent(new URL(request.url).pathname);
  } catch {
    return new Response("bad request", { status: 400 });
  }
  const target = resolve(join(folder, path));
  if (target !== folder && !target.startsWith(folder + sep)) return new Response("not found", { status: 404 });
  const file = Bun.file(target);
  if (await file.exists()) return new Response(file);
  if (/\.[^/]*$/.test(path)) return new Response("not found", { status: 404 });
  return new Response(Bun.file(join(folder, "index.html")));
}

if (import.meta.main) {
  const server = Bun.serve({
    port: Number(process.env.PORT ?? 3000),
    hostname: "localhost",
    fetch: (request) => respond("dist", request),
  });
  console.log(`serving on ${server.url}`);
}
