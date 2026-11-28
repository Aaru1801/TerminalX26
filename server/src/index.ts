// Conduit MC server. Run on the master computer: `npm start` (or `npm run dev:sim` for practice workers).
// It listens on 127.0.0.1 only. Phones, judges and workers reach it through a Cloudflare Tunnel (TEAM_PROMPT.md §4).

import { createServer } from 'node:http';
import path from 'node:path';
import { createApi } from './api.js';
import { Engine } from './engine.js';
import { attachSockets } from './sockets.js';

try {
  process.loadEnvFile('.env');
} catch {
  /* no .env: use the real environment */
}

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '127.0.0.1';
const simulate = process.argv.includes('--simulate') || process.env.CONDUIT_SIMULATE === '1';
const token = process.env.CONDUIT_TOKEN || undefined;
const apiKey = process.env.CONDUIT_API_KEY || undefined;
const webDir = process.env.CONDUIT_WEB_DIR ? path.resolve(process.env.CONDUIT_WEB_DIR) : undefined;

const engine = new Engine();
const server = createServer(createApi(engine, { apiKey, webDir }));
attachSockets(server, engine, { token, apiKey, simulate });

server.listen(PORT, HOST, () => {
  const llm = process.env.CONDUIT_LLM !== 'off' && (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
  console.log(`Conduit MC on http://${HOST}:${PORT}  (REST /api, events /ws, workers /worker)`);
  console.log(`  sizing:  ${llm ? 'Claude, with keyword fallback' : 'keywords only (set ANTHROPIC_API_KEY to size with Claude)'}`);
  console.log(`  workers: ${token ? 'token required' : 'NONE CAN JOIN: set CONDUIT_TOKEN in server/.env'}`);
  console.log(`  practice workers: ${simulate ? 'on for every sub without a real worker' : 'off'}`);
  console.log(`  remote access: ${apiKey ? 'needs X-Conduit-Key' : 'OFF: only this machine can use the API until CONDUIT_API_KEY is set'}`);
  if (webDir) console.log(`  website: serving ${webDir}`);
  console.log(`  public URL: run \`cloudflared tunnel --url http://127.0.0.1:${PORT}\` (or your named tunnel)`);
});

const shutdown = () => {
  engine.stop();
  server.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
