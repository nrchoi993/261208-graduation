import { FONTS, PAPERS, RELATIONSHIPS, DEFAULT_ENTRIES, normalizeConfig } from "../public/model.mjs";
import { deliverLetter } from "../server/google-forms.mjs";
import { json, readJson } from "../server/http.mjs";
import { createLetter, editReferenceOK, readOwnedLetter, readableLetter, updateGoogleStatus, updateOwnedLetter } from "../server/store.mjs";

const LIMITS = { studentId: 20, classroom: 20, number: 12, studentName: 35, sender: 60, otherRelationship: 50 };

function validLetter(value, entries) {
  if (!value || typeof value !== "object") return null;
  const letter = {};
  for (const [field, limit] of Object.entries(LIMITS)) {
    const text = value[field] ?? "";
    if (typeof text !== "string" || text.length > limit || /[\r\n]/u.test(text)) return null;
    letter[field] = text.trim();
  }
  if (!RELATIONSHIPS.includes(value.relationship) || !letter.studentId || !letter.studentName || !letter.sender) return null;
  if ((entries.classroom && !letter.classroom) || (entries.number && !letter.number)) return null;
  if (value.relationship === "기타" && !letter.otherRelationship) return null;
  if (value.relationship !== "기타") letter.otherRelationship = "";
  if (typeof value.body !== "string" || !value.body.trim() || value.body.length > 4000) return null;
  if (!FONTS.some(({ key }) => key === value.font) || !PAPERS.some(({ key }) => key === value.paper)) return null;
  return { ...letter, relationship: value.relationship, body: value.body, font: value.font, paper: value.paper };
}

const missing = () => json(404, { ok: false, code: "missing" });
const done = (record) => json(200, { ok: true, record: readableLetter(record) });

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
        const saved = await updateOwnedLetter(reference, payload.revision, letter);
        if (saved === "conflict") return json(409, { ok: false, code: "conflict" });
        return saved ? done(saved) : missing();
      }

      const { created, record } = await createLetter(reference, letter);
      if (!record) return missing();
      if (created) {
        const mirror = await deliverLetter(letter, entries).catch(() => "unknown");
        await updateGoogleStatus(record.id, mirror).catch(() => {});
      }
      return done(record);
    } catch {
      return json(503, { ok: false, code: "storage" });
    }
  },
};
