import { createHash, timingSafeEqual } from "node:crypto";
import { redis } from "./redis.mjs";

const LETTERS = "graduation-letter:v3:letters";
const ROSTER = "graduation-letter:v3:roster";
const EMPTY_ROSTER = { students: [], revision: 0 };
export function editReferenceOK(reference) {
  const { id, token } = reference ?? {};
  return typeof id === "string" && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u.test(id) &&
  typeof token === "string" && /^[\da-f]{64}$/u.test(token);
}

function tokenHash(token) {
  return createHash("sha256").update(token).digest("hex");
}

function ownerMatches(record, token) {
  const hash = Buffer.from(record?.editHash ?? "", "hex");
  return hash.length === 32 && timingSafeEqual(hash, Buffer.from(tokenHash(token), "hex"));
}

function fromRedis(value) {
  return typeof value === "string" ? JSON.parse(value) : value;
}

export function readableLetter({ id, revision, letter, createdAt, updatedAt }) {
  return { id, revision, letter, createdAt, updatedAt };
}

export async function readOwnedLetter(reference) {
  const raw = await redis("HGET", LETTERS, reference.id);
  const record = raw ? fromRedis(raw) : null;
  return ownerMatches(record, reference.token) ? record : null;
}

export async function createLetter(reference, letter) {
  const now = new Date().toISOString();
  const record = {
    id: reference.id,
    editHash: tokenHash(reference.token),
    letter,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    googleStatus: "pending",
  };
  const created = await redis("HSETNX", LETTERS, record.id, JSON.stringify(record));
  return Number(created) === 1
    ? { created: true, record }
    : { created: false, record: await readOwnedLetter(reference) };
}

const UPDATE_LETTER = `
local raw = redis.call("HGET", KEYS[1], ARGV[1])
if not raw then return nil end
local record = cjson.decode(raw)
if record.editHash ~= ARGV[2] then return nil end
if record.revision ~= tonumber(ARGV[3]) then return "conflict" end
record.letter = cjson.decode(ARGV[4])
record.updatedAt = ARGV[5]
record.revision = record.revision + 1
local next = cjson.encode(record)
redis.call("HSET", KEYS[1], ARGV[1], next)
return next
`;

export async function updateOwnedLetter(reference, revision, letter) {
  if (!await readOwnedLetter(reference)) return null;
  const result = await redis("EVAL", UPDATE_LETTER, 1, LETTERS,
    reference.id, tokenHash(reference.token), revision, JSON.stringify(letter), new Date().toISOString());
  return result === "conflict" || result === null ? result : fromRedis(result);
}

const UPDATE_GOOGLE_STATUS = `
local raw = redis.call("HGET", KEYS[1], ARGV[1])
if not raw then return 0 end
local record = cjson.decode(raw)
record.googleStatus = ARGV[2]
return redis.call("HSET", KEYS[1], ARGV[1], cjson.encode(record))
`;

export function updateGoogleStatus(id, status) {
  return redis("EVAL", UPDATE_GOOGLE_STATUS, 1, LETTERS, id, status);
}

export async function readRoster() {
  const raw = await redis("GET", ROSTER);
  return raw ? fromRedis(raw) : EMPTY_ROSTER;
}

const SAVE_ROSTER = `
local raw = redis.call("GET", KEYS[1])
local revision = 0
if raw then revision = cjson.decode(raw).revision end
if revision ~= tonumber(ARGV[1]) then return 0 end
redis.call("SET", KEYS[1], ARGV[2])
return 1
`;

export async function saveRoster(students, revision) {
  const record = { students, revision: revision + 1 };
  const saved = await redis("EVAL", SAVE_ROSTER, 1, ROSTER, revision, JSON.stringify(record));
  return Number(saved) === 1 ? record : null;
}

export async function listLetters() {
  const values = await redis("HVALS", LETTERS);
  return values.map((raw) => {
    const record = fromRedis(raw);
    return { ...readableLetter(record), googleStatus: record.googleStatus };
  }).sort((a, b) =>
    a.letter.studentId.localeCompare(b.letter.studentId, "ko", { numeric: true }) ||
    a.createdAt.localeCompare(b.createdAt));
}
