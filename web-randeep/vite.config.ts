import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev: the API and the live socket go through this proxy to the Conduit MC, so the browser sees one origin
// (the MC accepts browser sockets only from its own origin or CONDUIT_ALLOWED_ORIGINS). Use VITE_API_URL=/ to go live.
// Point it at another MC with CONDUIT_DEV_API=http://localhost:8090 npm run dev.
const target = process.env.CONDUIT_DEV_API || 'http://localhost:8080';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      '/api': { target },
      '/ws': { target, ws: true },
    },
  },
});
