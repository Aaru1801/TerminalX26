import { LIMITS } from "../../shared/limits.js";

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

// Names that usually hold secrets. This is a courtesy check: name filtering cannot catch every secret.
const BLOCKED: RegExp[] = [
  /^\.env(\..*)?$/i,
  /\.(pem|key|p12|pfx|ppk|jks|keystore|kdbx)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)$/i,
  /^\.?(npmrc|netrc|pypirc|git-credentials|htpasswd|pgpass)$/i,
  /^credentials?(\.[a-z0-9]+)?$/i,
  /^secrets?\.[a-z0-9]+$/i,
  /service[-_]?account.*\.json$/i,
  /^(authorized_keys|known_hosts)$/i,
];

/** The last path segment with control characters removed. Kills "../" and absolute paths. */
export function baseName(raw: string): string {
  return String(raw)
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .split(/[\\/]/)
    .pop()!
    .trim();
}

/** Why Conduit refuses to store or forward a file with this name, or null. */
export function blockedReason(raw: string): string | null {
  const base = baseName(raw);
  // Windows and sanitizeName drop trailing dots and spaces, so "id_rsa." must count as "id_rsa".
  const stored = base.replace(/[. ]+$/, "");
  return BLOCKED.some((re) => re.test(base) || re.test(stored))
    ? `"${base.slice(0, 60)}" looks like a secret or credential file, so Conduit refuses it`
    : null;
}

/** A display and save name that is safe on macOS, Linux and Windows. Never a path. */
export function sanitizeName(raw: string): string {
  let n = baseName(raw)
    .replace(/[<>:"|?*]/g, "_")
    .replace(/^\.+/, (dots) => "_".repeat(dots.length))
    .replace(/[. ]+$/, "");
  if (RESERVED.test(n)) n = "_" + n;
  if (n.length > LIMITS.fileNameChars) {
    const dot = n.lastIndexOf(".");
    const ext = dot > 0 && n.length - dot <= 12 ? n.slice(dot) : "";
    n = n.slice(0, LIMITS.fileNameChars - ext.length) + ext;
  }
  return n || "file";
}

export const looksLikePrivateKey = (head: Buffer) => /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(head.toString("latin1"));
