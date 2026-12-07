import { FONTS, PAPERS, RELATIONSHIPS, DEFAULT_ENTRIES, normalizeConfig } from "../model.mjs";
import { deliverLetter } from "../google-forms.mjs";

const LIMITS = { studentId: 20, classroom: 20, number: 12, studentName: 35, sender: 60, otherRelationship: 50 };
const reply = (status, body, extra = {}) => Response.json(body, {
  status, headers: { "Cache-Control": "no-store", ...extra },
});

function readLetter(value, entries) {
  if (!value || typeof value !== "object") return null;
  const letter = {};
  for (const [field, limit] of Object.entries(LIMITS)) {
    const valueForField = value[field] ?? "";
    if (typeof valueForField !== "string" || valueForField.length > limit || /[\r\n]/u.test(valueForField)) return null;
    letter[field] = valueForField.trim();
  }
  if (!RELATIONSHIPS.includes(value.relationship)) return null;
  if (!letter.studentId || !letter.studentName || !letter.sender) return null;
  if ((entries.classroom && !letter.classroom) || (entries.number && !letter.number)) return null;
  if (value.relationship === "기타" && !letter.otherRelationship) return null;
  if (typeof value.body !== "string" || !value.body.trim() || value.body.length > 4000) return null;
  if (!FONTS.some(({ key }) => key === value.font) || !PAPERS.some(({ key }) => key === value.paper)) return null;
  return { ...letter, relationship: value.relationship, body: value.body, font: value.font, paper: value.paper };
}

export default {
  async fetch(request) {
    if (request.method !== "POST") return reply(405, { ok: false, code: "method" }, { Allow: "POST" });
    if (!/^application\/json(?:\s*;|$)/iu.test(request.headers.get("content-type") ?? "")) {
      return reply(415, { ok: false, code: "invalid" });
    }
    let payload;
    try {
      if (Number(request.headers.get("content-length") ?? 0) > 65536) return reply(413, { ok: false, code: "invalid" });
      const text = await request.text();
      if (text.length > 24000) return reply(413, { ok: false, code: "invalid" });
      payload = JSON.parse(text);
    } catch {
      return reply(400, { ok: false, code: "invalid" });
    }
    const entries = payload?.entries ? normalizeConfig(payload.entries) : DEFAULT_ENTRIES;
    const letter = entries && readLetter(payload?.letter, entries);
    if (!letter) return reply(400, { ok: false, code: "invalid" });

    const result = await deliverLetter(letter, entries);
    if (result === "accepted") return reply(200, { ok: true });
    if (result === "unavailable") return reply(503, { ok: false, code: "unavailable" });
    if (result === "invalid" || result === "rejected") return reply(422, { ok: false, code: "rejected" });
    return reply(502, { ok: false, code: "unknown" });
  },
};
