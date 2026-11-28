import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Dev: /api and the live socket go through this proxy to the Conduit MC, so the browser sees one origin
// (the MC accepts browser sockets only from its own origin or CONDUIT_ALLOWED_ORIGINS). `npm run dev:live` sets VITE_API_URL=/ (.env.live).
// Point it at another MC with CONDUIT_DEV_API=http://localhost:8090 npm run dev:live.
const target = process.env.CONDUIT_DEV_API || "http://localhost:8080";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // 5173 is conduit/web and 5174 is web-randeep.
  server: {
    port: 5175,
    proxy: {
      "/api": { target },
      "/ws": { target, ws: true },
    },
  },
});
