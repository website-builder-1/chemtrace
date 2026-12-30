// Vite plugin: after the normal build, renders the public pages to HTML files in the
// build output (scripts/prerender.tsx). It never fails the build: if rendering breaks,
// the site is published as the plain app shell and the build log says so.
import { execFileSync } from "child_process";
import path from "path";
import react from "@vitejs/plugin-react-swc";
import { build, type Plugin } from "vite";

export function prerenderPublicPages(): Plugin {
  let root = process.cwd();
  let outDir = "dist";
  let mode = "production";
  let skip = false;
  return {
    name: "prerender-public-pages",
    apply: "build",
    configResolved(config) {
      root = config.root;
      outDir = path.resolve(config.root, config.build.outDir);
      mode = config.mode;
      skip = Boolean(config.build.ssr);
    },
    async closeBundle() {
      if (skip) return;
      const work = path.resolve(root, "node_modules/.prerender");
      try {
        await build({
          configFile: false,
          root,
          mode,
          logLevel: "warn",
          plugins: [react()],
          resolve: { alias: { "@": path.resolve(root, "src") } },
          build: {
            ssr: "scripts/prerender.tsx",
            outDir: work,
            emptyOutDir: true,
            rollupOptions: { output: { format: "esm", entryFileNames: "prerender.mjs" } },
          },
        });
        execFileSync(process.execPath, [path.join(work, "prerender.mjs"), outDir], { stdio: "inherit", cwd: root });
      } catch (error) {
        console.warn("[prerender] failed, site keeps the plain app shell:", error);
      }
    },
  };
}
