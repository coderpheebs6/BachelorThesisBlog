// Access code and visitor session helpers.
//
// The access code itself is never stored: only an scrypt hash of it, in the
// ACCESS_CODE_HASH environment variable on the server (not in the repo).
// After a correct code the visitor gets a signed cookie; the server checks the
// signature on every request, so it cannot be faked from the browser.
const crypto = require("node:crypto");

const SCRYPT_KEY_LENGTH = 32;

function hashAccessCode(code) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(code), salt, SCRYPT_KEY_LENGTH).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

// Accepts the value as pasted into a host's settings: with or without the
// "ACCESS_CODE_HASH=" prefix, quotes or surrounding spaces.
function normalizeStoredHash(storedHash) {
  return String(storedHash || "")
    .trim()
    .replace(/^ACCESS_CODE_HASH\s*=\s*/, "")
    .replace(/^["']|["']$/g, "")
    .trim();
}

function isValidStoredHash(storedHash) {
  return /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{64}$/.test(normalizeStoredHash(storedHash));
}

function verifyAccessCode(code, storedHash) {
  const [scheme, salt, hash] = normalizeStoredHash(storedHash).split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = crypto.scryptSync(String(code), salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

// Session token: "v1.<expires>.<signature>", signed with SESSION_SECRET.
function sign(payload, secret) {
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}

function createSessionToken(secret, maxAgeMs) {
  const payload = `v1.${Date.now() + maxAgeMs}`;
  return `${payload}.${sign(payload, secret)}`;
}

function isValidSessionToken(token, secret) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return false;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = Buffer.from(sign(payload, secret));
  const actual = Buffer.from(parts[2]);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return false;
  return Number(parts[1]) > Date.now();
}

module.exports = { hashAccessCode, verifyAccessCode, isValidStoredHash, createSessionToken, isValidSessionToken };
