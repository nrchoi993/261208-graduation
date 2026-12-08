import { guessColumns, parseTable } from "./model.mjs";

const tidy = (value) => String(value ?? "").trim();
const identity = (value) => tidy(value).normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
const byStudentId = new Intl.Collator("ko", { numeric: true });

export function studentKey(letter) {
  const id = identity(letter.studentId);
  const name = tidy(letter.studentName).normalize("NFC");
  return id && name ? JSON.stringify([id, name]) : "";
}

export function matchesRosterName(roster, letter) {
  const id = identity(letter.studentId);
  const name = tidy(letter.studentName).normalize("NFC");
  return Boolean(id && name && roster.some((student) =>
    identity(student.studentId) === id && tidy(student.studentName).normalize("NFC") === name));
}

function readRosterRows(value) {
  const firstLine = value.split(/\r?\n/u, 1)[0];
  if (firstLine.includes("\t")) return parseTable(value, "\t");
  if (firstLine.includes(",")) return parseTable(value);
  return value.split(/\r\n?|\n/u).filter((line) => line.trim()).map((line) => line.trim().split(/\s+(.+)/u, 2));
}

export function parseRoster(value) {
  const input = value.replace(/^\uFEFF/u, "").trim();
  if (!input) return [];

  const rows = readRosterRows(input);
  const headings = guessColumns(rows[0]);
  const hasHeadings = headings.studentId !== undefined && headings.studentName !== undefined;
  const fields = hasHeadings ? [headings.studentId, headings.studentName] : [0, 1];
  const records = (hasHeadings ? rows.slice(1) : rows).map((row) => ({
    studentId: tidy(row[fields[0]]),
    studentName: tidy(row[fields[1]]),
  }));

  const ids = new Set();
  for (const [index, { studentId, studentName }] of records.entries()) {
    if (!studentId || !studentName) throw new Error((index + 1) + "번째 학생의 학번과 이름을 모두 입력해 주세요.");
    const id = identity(studentId);
    if (ids.has(id)) throw new Error("학번 " + studentId + "이(가) 두 번 들어 있습니다. 명렬을 확인해 주세요.");
    ids.add(id);
  }
  return records;
}

export function formatRoster(records) {
  return records.map(({ studentId, studentName }) =>
    [studentId, studentName].map((value) => /[,\n\r\t"]/u.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value).join(",")
  ).join("\n");
}

export function guardianLabel({ relationship, otherRelationship, sender }) {
  if (otherRelationship && (!relationship || relationship === "기타" || relationship === otherRelationship)) {
    return "기타 · " + otherRelationship;
  }
  if (relationship === "기타" && sender) return "기타 · " + sender;
  return relationship || "관계 미기재";
}

export function matchRoster(roster, letters, responsesLoaded) {
  const records = roster.map((student) => ({ ...student, letters: [], conflicts: 0 }));
  const byId = new Map(records.map((student) => [identity(student.studentId), student]));
  const unmatchedKeys = new Set();

  for (const letter of letters) {
    const student = byId.get(identity(letter.studentId));
    if (student && identity(student.studentName) === identity(letter.studentName)) {
      student.letters.push(letter);
    } else {
      if (student) student.conflicts += 1;
      unmatchedKeys.add(letter.key);
    }
  }

  const counts = { submitted: 0, missing: 0, review: 0, unchecked: 0 };
  for (const student of records) {
    student.state = !responsesLoaded ? "unchecked"
      : student.letters.length ? "submitted"
        : student.conflicts ? "review" : "missing";
    counts[student.state] += 1;
  }

  records.sort((left, right) => byStudentId.compare(left.studentId, right.studentId));
  return { records, counts, unmatchedKeys };
}
