import { FONTS, LETTER_SIZES, PAPERS, RELATIONSHIPS } from "../public/model.mjs";
import { deliverLetter } from "./google-forms.mjs";
import { updateGoogleStatus } from "./store.mjs";

const LIMITS = { studentId: 20, classroom: 20, number: 12, studentName: 35, recipient: 80, sender: 60, otherRelationship: 50 };

export function validLetter(value, entries) {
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
  const size = value.size ?? "auto";
  if (!LETTER_SIZES.some(({ key }) => key === size)) return null;
  return { ...letter, relationship: value.relationship, body: value.body, font: value.font, paper: value.paper, size };
}

export async function mirrorLetter(record) {
  const letter = { ...record.letter, submissionId: record.id, revision: record.revision };
  const status = await deliverLetter(letter, record.formEntries).catch(() => "unknown");
  await updateGoogleStatus(record.id, record.revision, status).catch(() => {});
  return status;
}
