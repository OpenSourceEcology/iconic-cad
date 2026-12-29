// =====================================================
// SHARE — zero-backend URL-hash design sharing.
// Compresses a serialized layout JSON using browser-native CompressionStream
// ('deflate-raw') + base64url into `#share=<payload>`. Falls back cleanly to
// plain base64url if CompressionStream is unavailable.
// =====================================================

export const SHARE_PREFIX = '#share=';

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const MAX_DECODED_BYTES = 1_000_000; // 1 MB cap to prevent decompression-bomb DoS

async function streamToBytes(stream, maxBytes = MAX_DECODED_BYTES) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* ignore */ }
      throw new Error('Share link payload exceeds maximum allowed size');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

export async function encodeSharePayload(obj) {
  const raw = new TextEncoder().encode(JSON.stringify(obj));
  if (typeof CompressionStream === 'function') {
    const cs = new CompressionStream('deflate-raw');
    const w = cs.writable.getWriter();
    w.write(raw);
    w.close();
    const compressed = await streamToBytes(cs.readable);
    return 'z.' + toBase64Url(compressed);
  }
  return 'p.' + toBase64Url(raw);
}

export async function decodeSharePayload(token) {
  if (!token || typeof token !== 'string') throw new Error('Empty share link');
  const dot = token.indexOf('.');
  if (dot < 1) throw new Error('Invalid share link format');
  const mode = token.slice(0, dot);
  const bytes = fromBase64Url(token.slice(dot + 1));
  if (mode === 'z') {
    if (typeof DecompressionStream !== 'function') throw new Error('Browser cannot decode compressed share links');
    const ds = new DecompressionStream('deflate-raw');
    const w = ds.writable.getWriter();
    w.write(bytes);
    w.close();
    const raw = await streamToBytes(ds.readable);
    return JSON.parse(new TextDecoder().decode(raw));
  }
  if (mode === 'p') {
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  throw new Error('Unknown share link encoding');
}

export async function buildShareUrl(obj, baseHref = globalThis.location?.href || '') {
  const token = await encodeSharePayload(obj);
  const base = baseHref.split('#')[0];
  return `${base}${SHARE_PREFIX}${token}`;
}

export async function readShareFromHash(hash = globalThis.location?.hash || '') {
  if (!hash || !hash.startsWith(SHARE_PREFIX)) return null;
  return decodeSharePayload(hash.slice(SHARE_PREFIX.length));
}
