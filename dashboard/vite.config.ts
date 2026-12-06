import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

// Built into the website as /dashboard; `npm run dev` serves it at the root for local work.
export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: command === "build" ? "/dashboard/" : "/",
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  build: { outDir: "../public/dashboard", emptyOutDir: true },
  server: { port: 8787, strictPort: true },
}));
