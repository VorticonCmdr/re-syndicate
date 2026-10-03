import { defineConfig } from "vite";
import { createReadStream, existsSync, statSync } from "node:fs";
import { resolve } from "node:path";

// Development convenience only: no original assets enter the production build.
function localCD() {
  const image = resolve("game/CD/Syndicate.bin");
  return {
    name: "local-original-cd",
    configureServer(server) {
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
  build: {
    rollupOptions: {
      input: { index: resolve("index.html"), viewer: resolve("viewer.html") },
    },
  },
});
