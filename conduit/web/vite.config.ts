import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In dev the API lives on the MC's port. Override with CONDUIT_DEV_API=http://localhost:8090.
const target = process.env.CONDUIT_DEV_API || "http://localhost:8080";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@shared": fileURLToPath(new URL("../shared", import.meta.url)) },
  },
  build: { outDir: "dist", emptyOutDir: true, sourcemap: false },
  server: {
    port: 5173,
    fs: { allow: [".."] },
    proxy: {
      "/api": { target },
      "/worker": { target, ws: true },
      "/ws": { target, ws: true },
    },
  },
});
