import { createHash, timingSafeEqual } from "node:crypto";
import { redis } from "./redis.mjs";
import { guardianLabel, studentKey } from "../public/roster.mjs";

const LETTERS = "graduation-letter:v3:letters";
// The tag places the history hash in the same Redis slot as the existing letters hash.
const VERSIONS = "{" + LETTERS + "}:versions";
const ROSTER = "graduation-letter:v3:roster";
const EMPTY_ROSTER = { students: [], revision: 0 };
export const letterIdOK = (id) => typeof id === "string" && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u.test(id);
export function editReferenceOK(reference) {
  const { id, token } = reference ?? {};
  return letterIdOK(id) && typeof token === "string" && /^[\da-f]{64}$/u.test(token);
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

export function teacherLetter(record) {
  return { ...readableLetter(record), actor: record.actor, googleStatus: record.googleStatus, formEntries: record.formEntries };
}

export async function readActiveLetter(id) {
  const raw = await redis("HGET", LETTERS, id);
  const record = raw ? fromRedis(raw) : null;
  return record?.letter ? record : null;
}

export async function readOwnedLetter(reference) {
  const record = await readActiveLetter(reference.id);
  return ownerMatches(record, reference.token) ? record : null;
}

export async function createLetter(reference, letter, formEntries) {
  const now = new Date().toISOString();
  const record = {
    id: reference.id,
    editHash: tokenHash(reference.token),
    letter,
    formEntries,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    actor: "submission",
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
if record.deleted or record.editHash ~= ARGV[2] then return nil end
if record.revision ~= tonumber(ARGV[3]) then return "conflict" end
local archived = {
  id = record.id, revision = record.revision, letter = record.letter,
  createdAt = record.createdAt, updatedAt = record.updatedAt,
  actor = record.actor, googleStatus = record.googleStatus
}
record.historyStart = record.historyStart or record.revision
record.letter = cjson.decode(ARGV[4])
record.updatedAt = ARGV[5]
record.formEntries = cjson.decode(ARGV[6])
record.actor = ARGV[7]
record.googleStatus = "pending"
record.revision = record.revision + 1
local next = cjson.encode(record)
redis.call("HSET", KEYS[2], ARGV[1] .. ":" .. ARGV[3], cjson.encode(archived))
redis.call("HSET", KEYS[1], ARGV[1], next)
return next
`;

export async function updateLetter(current, revision, letter, formEntries, actor) {
  if (revision !== current.revision) return "conflict";
  const previousTime = Date.parse(current.updatedAt ?? current.createdAt);
  const updatedAt = new Date(Math.max(Date.now(), (previousTime || 0) + 1)).toISOString();
  const result = await redis("EVAL", UPDATE_LETTER, 2, LETTERS, VERSIONS,
    current.id, current.editHash, revision, JSON.stringify(letter), updatedAt, JSON.stringify(formEntries), actor);
  return result === "conflict" || result === null ? result : fromRedis(result);
}

const UPDATE_GOOGLE_STATUS = `
local raw = redis.call("HGET", KEYS[1], ARGV[1])
if not raw then return 0 end
local record = cjson.decode(raw)
if record.deleted then return 0 end
local key = KEYS[1]
local field = ARGV[1]
if record.revision ~= tonumber(ARGV[2]) then
  key = KEYS[2]
  field = ARGV[1] .. ":" .. ARGV[2]
  raw = redis.call("HGET", key, field)
  if not raw then return 0 end
  record = cjson.decode(raw)
end
record.googleStatus = ARGV[3]
redis.call("HSET", key, field, cjson.encode(record))
return 1
`;

export function updateGoogleStatus(id, revision, status) {
  return redis("EVAL", UPDATE_GOOGLE_STATUS, 2, LETTERS, VERSIONS, id, revision, status);
}

const DELETE_LETTER = `
local raw = redis.call("HGET", KEYS[1], ARGV[1])
if not raw then return 0 end
local record = cjson.decode(raw)
if record.deleted then return 0 end
if record.revision ~= tonumber(ARGV[2]) then return "conflict" end
for revision = (record.historyStart or record.revision), record.revision - 1 do
  redis.call("HDEL", KEYS[2], ARGV[1] .. ":" .. revision)
end
redis.call("HSET", KEYS[1], ARGV[1], cjson.encode({deleted = true}))
return 1
`;

export function deleteLetter(id, revision) {
  return redis("EVAL", DELETE_LETTER, 2, LETTERS, VERSIONS, id, revision);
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

async function activeLetters() {
  const values = await redis("HVALS", LETTERS);
  return values.map(fromRedis).filter((record) => record.letter);
}

const newestFirst = (a, b) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt) ||
  b.createdAt.localeCompare(a.createdAt) || b.revision - a.revision || b.id.localeCompare(a.id);
const groupKey = (record) => studentKey(record.letter) || record.id;

export async function listLetters() {
  const groups = new Map();
  for (const record of (await activeLetters()).sort(newestFirst)) {
    const key = groupKey(record);
    const count = 1 + record.revision - (record.historyStart ?? record.revision);
    const existing = groups.get(key);
    const guardian = guardianLabel(record.letter);
    if (existing) {
      existing.versionCount += count;
      if (!existing.guardians.includes(guardian)) existing.guardians.push(guardian);
    } else {
      groups.set(key, { ...teacherLetter(record), versionCount: count, guardians: [guardian] });
    }
  }
  return [...groups.values()].sort((a, b) =>
    a.letter.studentId.localeCompare(b.letter.studentId, "ko", { numeric: true }) ||
    a.letter.studentName.localeCompare(b.letter.studentName, "ko"));
}

export async function listVersions(id) {
  const active = await activeLetters();
  const record = active.find((entry) => entry.id === id);
  if (!record) return null;
  const key = groupKey(record);
  const records = active.filter((entry) => groupKey(entry) === key);
  const fields = [];
  for (const entry of records) {
    for (let revision = entry.historyStart ?? entry.revision; revision < entry.revision; revision += 1) {
      fields.push(entry.id + ":" + revision);
    }
  }
  if (fields.length) {
    const snapshots = await redis("HMGET", VERSIONS, ...fields);
    for (const raw of snapshots) {
      if (raw) records.push(fromRedis(raw));
    }
  }
  return records.sort(newestFirst).map(teacherLetter);
}
