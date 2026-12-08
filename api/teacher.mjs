import { DEFAULT_ENTRIES, letterIdOK, normalizeConfig } from "../public/model.mjs";
import { SetupError, json, readJson } from "../server/http.mjs";
import { mirrorLetter, validLetter } from "../server/letters.mjs";
import { checkAttempts, verifyPassword, sessionCookie, clearSessionCookie, clearAttempts, teacherAuthenticated } from "../server/teacher-auth.mjs";
import { deleteLetter, listLetters, listVersions, readActiveLetter, readRoster, saveRoster, teacherLetter, updateLetter } from "../server/store.mjs";
import { parseRoster, formatRoster } from "../public/roster.mjs";

function normalizeRoster(value) {
  if (!Array.isArray(value) || value.length > 1000) return null;
  for (const student of value) {
    if (!student || typeof student.studentId !== "string" || typeof student.studentName !== "string" ||
      student.studentId.length > 40 || student.studentName.length > 50 ||
      /[\r\n]/u.test(student.studentId + student.studentName)) return null;
  }
  try {
    return parseRoster(formatRoster(value));
  } catch {
    return null;
  }
}

const invalid = () => json(400, { ok: false, code: "invalid" });
const missing = () => json(404, { ok: false, code: "missing" });
const conflict = () => json(409, { ok: false, code: "conflict" });

export default {
  async fetch(request) {
    try {
      if (request.method === "GET") {
        if (!teacherAuthenticated(request)) return json(401, { ok: false, code: "login" });
        const [roster, letters] = await Promise.all([readRoster(), listLetters()]);
        return json(200, { ok: true, roster, letters });
      }

      if (request.method !== "POST") return json(405, { ok: false }, { Allow: "GET, POST" });
      const payload = await readJson(request, 262144);
      if (!payload) return json(400, { ok: false, code: "invalid" });
      if (payload.action === "login") {
        if (typeof payload.password !== "string" || payload.password.length > 128 || !payload.password) {
          return json(400, { ok: false, code: "password" });
        }
        const key = await checkAttempts(request);
        if (!key) return json(429, { ok: false, code: "locked" }, { "Retry-After": "900" });
        if (!await verifyPassword(payload.password)) return json(401, { ok: false, code: "password" });
        await clearAttempts(key).catch(() => {});
        return json(200, { ok: true }, { "Set-Cookie": sessionCookie() });
      }
      if (payload.action === "logout") return json(200, { ok: true }, { "Set-Cookie": clearSessionCookie() });
      if (!teacherAuthenticated(request)) return json(401, { ok: false, code: "login" });
      const { action, id, revision } = payload;
      if (action === "roster") {
        if (!Number.isSafeInteger(revision) || revision < 0) return invalid();
        const students = normalizeRoster(payload.students);
        if (!students) return invalid();
        const saved = await saveRoster(students, revision);
        return saved ? json(200, { ok: true, roster: saved }) : conflict();
      }
      if (!letterIdOK(id)) return invalid();
      if (action === "versions") {
        const versions = await listVersions(id);
        return versions ? json(200, { ok: true, versions }) : missing();
      }
      if (!Number.isSafeInteger(revision) || revision < 1) return invalid();
      if (action === "delete") {
        const result = await deleteLetter(id, revision);
        if (result === "conflict") return conflict();
        return Number(result) === 1 ? json(200, { ok: true }) : missing();
      }
      if (action !== "edit") return invalid();
      const current = await readActiveLetter(id);
      if (!current) return missing();
      const entries = payload.entries ? normalizeConfig(payload.entries) : current.formEntries ?? DEFAULT_ENTRIES;
      const size = payload.letter?.size ?? current.letter.size;
      const letter = entries && validLetter({ ...payload.letter, size }, entries);
      if (!letter) return invalid();
      const saved = await updateLetter(current, revision, letter, entries, "teacher");
      if (saved === "conflict") return conflict();
      if (!saved) return missing();
      const googleStatus = await mirrorLetter(saved);
      return json(200, { ok: true, record: teacherLetter({ ...saved, googleStatus }) });
    } catch (error) {
      const code = error instanceof SetupError ? error.code : "setup";
      console.warn("Teacher API setup:", code);
      return json(503, { ok: false, code });
    }
  },
};
