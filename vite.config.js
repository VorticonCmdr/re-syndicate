import { defineConfig } from "vite";
import { createReadStream, existsSync, statSync } from "node:fs";
import { resolve } from "node:path";

// Development convenience only: no original assets enter the production build.
function localCD() {
  const image = resolve("game/CD/Syndicate.bin");
  const exe = resolve("game/exe/MAIN.EXE");
  return {
    name: "local-original-cd",
    configureServer(server) {
      server.middlewares.use("/__local-game/exe", (request, response) => {
        if (request.method !== "GET" || !existsSync(exe)) {
          response.statusCode = 404;
          response.end();
          return;
        }
        response.setHeader("Content-Type", "application/octet-stream");
        response.setHeader("Cache-Control", "no-store");
        createReadStream(exe).on("error", () => response.destroy()).pipe(response);
      });
      server.middlewares.use("/__local-game/cd", (request, response) => {
        if (!["GET", "HEAD"].includes(request.method) || !existsSync(image)) {
          response.statusCode = 404;
          response.end();
          return;
        }
        response.setHeader("Content-Type", "application/octet-stream");
        response.setHeader("Content-Length", statSync(image).size);
        response.setHeader("Cache-Control", "no-store");
        if (request.method === "HEAD") response.end();
        else
          createReadStream(image)
            .on("error", () => response.destroy())
            .pipe(response);
      });
    },
  };
}
export default defineConfig({
  base: "./",
  plugins: [localCD()],
  // game/ (CD image, traces with tens of thousands of dumps), drafts/, ghidra/ and agent worktrees
  // are never served as modules; watching them kept the dev server busy.
  // Anchored at the project root: a bare "**/game/**" also matched src/game/ and left the runtime's
  // own modules unwatched (stale code served after edits).
  server: { watch: { ignored: ["game", "drafts", "ghidra", ".claude"].map((d) => `${resolve(d)}/**`) } },
  build: {
    rollupOptions: {
      input: { index: resolve("index.html"), viewer: resolve("viewer.html"), game: resolve("game.html") },
    },
  },
});
