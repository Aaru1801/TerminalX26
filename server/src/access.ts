// Who may use the MC. It sits behind a Cloudflare Tunnel, so anyone with the URL can reach it.
// Requests made on the MC machine itself are trusted. Everything else (anything Cloudflare forwarded)
// must carry CONDUIT_API_KEY. Workers are checked separately, with CONDUIT_TOKEN.

import type { IncomingMessage } from 'node:http';
import { timingSafeEqual } from 'node:crypto';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
// cloudflared connects from 127.0.0.1, so a loopback address alone proves nothing: these headers mark a forwarded request.
const FORWARDED = ['cf-connecting-ip', 'cf-ray', 'x-forwarded-for', 'forwarded'];

export function sameSecret(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** True only for a request made on the MC machine itself, not one that came in through the tunnel. */
export function isLocal(req: IncomingMessage) {
  return LOOPBACK.has(req.socket.remoteAddress ?? '') && !FORWARDED.some((h) => req.headers[h] != null);
}

/** The caller's real address, for logs. */
export function clientIp(req: IncomingMessage) {
  const cf = req.headers['cf-connecting-ip'];
  return (typeof cf === 'string' && cf) || req.socket.remoteAddress || 'unknown';
}

export function keyMatches(given: unknown, apiKey: string | undefined) {
  return !!apiKey && typeof given === 'string' && sameSecret(given, apiKey);
}

/** Why a remote caller was turned away, or null if it may go ahead. */
export function refusal(req: IncomingMessage, given: unknown, apiKey: string | undefined): string | null {
  if (isLocal(req) || keyMatches(given, apiKey)) return null;
  if (!apiKey) return 'This MC only answers on its own machine. Set CONDUIT_API_KEY on the MC to allow access through Cloudflare.';
  return given ? 'Wrong Conduit key.' : 'This MC needs its Conduit key.';
}
