import { DEFAULT_ENTRIES, normalizeConfig } from "../public/model.mjs";
import { matchesRosterName } from "../public/roster.mjs";
import { json, readJson } from "../server/http.mjs";
import { mirrorLetter, validLetter } from "../server/letters.mjs";
import { createLetter, editReferenceOK, readOwnedLetter, readableLetter, readRoster, updateLetter } from "../server/store.mjs";

const missing = () => json(404, { ok: false, code: "missing" });
async function done(record, mirror = false) {
  const result = readableLetter(record);
  const [roster] = await Promise.all([
    !result.letter.recipient && readRoster().catch(() => null),
    mirror && mirrorLetter(record),
  ]);
  if (roster) {
    result.letter = { ...result.letter, nameMatchesRoster: matchesRosterName(roster.students, result.letter) };
  }
  return json(200, { ok: true, record: result });
}

export default {
  async fetch(request) {
    if (request.method !== "POST") return json(405, { ok: false, code: "method" }, { Allow: "POST" });
    const payload = await readJson(request, 65536);
    if (!payload || !editReferenceOK(payload.reference)) return json(400, { ok: false, code: "invalid" });
    const { action, reference } = payload;
    try {
      if (action === "read") {
        const record = await readOwnedLetter(reference);
        return record ? done(record) : missing();
      }
      if (action !== "create" && action !== "update") return json(400, { ok: false, code: "invalid" });
      const entries = payload.entries ? normalizeConfig(payload.entries) : DEFAULT_ENTRIES;
      const letter = entries && validLetter(payload.letter, entries);
      if (!letter) return json(400, { ok: false, code: "invalid" });

      if (action === "update") {
        if (!Number.isSafeInteger(payload.revision) || payload.revision < 1) {
          return json(400, { ok: false, code: "invalid" });
        }
        const current = await readOwnedLetter(reference);
        if (!current) return missing();
        letter.size = current.letter.size ?? "auto";
        const saved = await updateLetter(current, payload.revision, letter, entries, "parent");
        if (saved === "conflict") return json(409, { ok: false, code: "conflict" });
        return saved ? done(saved, true) : missing();
      }

      const { created, record } = await createLetter(reference, letter, entries);
      if (!record) return missing();
      return done(record, created);
    } catch {
      return json(503, { ok: false, code: "storage" });
    }
  },
};
