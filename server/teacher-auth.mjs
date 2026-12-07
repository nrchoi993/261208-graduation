import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { redis } from "./redis.mjs";
import { SetupError } from "./http.mjs";

const scryptAsync = promisify(scrypt);
const SCRYPT_OPTIONS = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const COOKIE = "__Host-graduation_teacher";
const SESSION_DURATION = 8 * 60 * 60;
const ATTEMPT_WINDOW = 15 * 60;

export async function passwordDigest(password, salt) {
  return scryptAsync(password, salt, 32, SCRYPT_OPTIONS);
}

function secretValue(name) {
  const value = process.env[name]?.trim() ?? "";
  const prefix = name + "=";
  return value.startsWith(prefix) ? value.slice(prefix.length).trim() : value;
}

function config() {
  const match = /^v1\.([\da-f]{32})\.([\da-f]{64})$/u.exec(secretValue("TEACHER_PASSWORD_HASH"));
  const secret = secretValue("SESSION_SECRET");
  if (!match) throw new SetupError("auth_hash");
  if (secret.length < 43) throw new SetupError("auth_session");
  const [, salt, hash] = match;
  const signingKey = createHmac("sha256", secret).update(match[0]).digest();
  return { salt: Buffer.from(salt, "hex"), hash: Buffer.from(hash, "hex"), signingKey };
}

export async function verifyPassword(password) {
  const { salt, hash } = config();
  return timingSafeEqual(await passwordDigest(password, salt), hash);
}

function sign(content, key) {
  return createHmac("sha256", key).update(content).digest("base64url");
}

export function sessionCookie() {
  const { signingKey } = config();
  const expires = Math.floor(Date.now() / 1000) + SESSION_DURATION;
  const content = expires + "." + randomBytes(18).toString("base64url");
  return COOKIE + "=" + content + "." + sign(content, signingKey) +
    "; Path=/; Max-Age=" + SESSION_DURATION + "; Secure; HttpOnly; SameSite=Strict";
}

export function clearSessionCookie() {
  return COOKIE + "=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Strict";
}

export function teacherAuthenticated(request) {
  const { signingKey } = config();
  const cookies = (request.headers.get("cookie") ?? "").split(";").map((cookie) => cookie.trim());
  const value = cookies.find((cookie) => cookie.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1) ?? "";
  const match = /^(\d{1,12})\.([\w-]{24})\.([\w-]{43})$/u.exec(value);
  if (!match || Number(match[1]) <= Date.now() / 1000) return false;
  const correct = sign(match[1] + "." + match[2], signingKey);
  return timingSafeEqual(Buffer.from(match[3]), Buffer.from(correct));
}

const COUNT_ATTEMPT = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then redis.call("EXPIRE", KEYS[1], tonumber(ARGV[1])) end
return count
`;

export async function checkAttempts(request) {
  const { signingKey } = config();
  const ip = (request.headers.get("x-vercel-forwarded-for") ?? request.headers.get("x-forwarded-for") ?? "unknown")
    .split(",")[0].trim().slice(0, 100);
  const key = "graduation-letter:v3:login:" + sign(ip, signingKey);
  const all = "graduation-letter:v3:login:total";
  const count = await redis("EVAL", COUNT_ATTEMPT, 1, key, ATTEMPT_WINDOW);
  if (Number(count) > 7) return null;
  const total = await redis("EVAL", COUNT_ATTEMPT, 1, all, ATTEMPT_WINDOW);
  return Number(total) <= 120 ? key : null;
}

export function clearAttempts(key) {
  return redis("DEL", key);
}
