export const FORM_ID = "1FAIpQLSd3fcYg0hRSAqO0j3KJF4TiPs_Dn-XOLRWiW0EjGBNG8Igr_Q";
export const FORM_ROOT = "https://docs.google.com/forms/d/e/" + FORM_ID;
export const FORM_URL = FORM_ROOT + "/viewform?usp=header";
export const DEFAULT_ENTRIES = Object.freeze({
  studentId: "entry.966642404",
  studentName: "entry.804461936",
  relationship: "entry.206256869",
  body: "entry.1667597083",
});
export const RELATIONSHIPS = ["엄마", "아빠", "함께 (엄마+아빠)", "기타"];

export const letterIdOK = (id) => typeof id === "string" &&
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/u.test(id);

export const FONTS = [
  { key: "noto-sans", title: "Noto Sans KR", family: "Noto Sans KR", group: "sans" },
  { key: "gowun-dodum", title: "고운돋움", family: "Gowun Dodum", group: "sans" },
  { key: "nanum-gothic", title: "나눔고딕", family: "Nanum Gothic", group: "sans" },
  { key: "gowun-batang", title: "고운바탕", family: "Gowun Batang", group: "serif" },
  { key: "noto-serif", title: "Noto Serif KR", family: "Noto Serif KR", group: "serif" },
  { key: "nanum-myeongjo", title: "나눔명조", family: "Nanum Myeongjo", group: "serif" },
];

export const PAPERS = [
  { key: "petal", title: "꽃길", textBounds: [.18, .60], artSlices: [.20, .66, .40, .29] },
  { key: "grove", title: "초록 잎", textBounds: [.22, .635], artSlices: [.23, .34, .40, .42] },
  { key: "sky", title: "별빛", textBounds: [.16, .815], artSlices: [.18, 0, .20, 0] },
  { key: "ribbon", title: "푸른 리본", textBounds: [.155, .86], artSlices: [.192, .35, .20, .32] },
  { key: "book", title: "새 장", textBounds: [.172, .74], artSlices: [.17, .32, .28, .39] },
];

export const DEFAULT_FONT = "gowun-batang";
export const DEFAULT_PAPER = "petal";
export const LETTER_SIZES = [
  { key: "auto", label: "자동" },
  { key: "square", label: "1:1" },
  { key: "portrait", label: "3:4" },
  { key: "a4", label: "A4" },
];

export const FIELD_DEFS = [
  { key: "studentId", label: "학생 학번", marker: "연결학번", aliases: ["학생학번", "학번", "학생번호", "학년반번호", "학급번호"] },
  { key: "classroom", label: "반", marker: "연결반", aliases: ["반", "학급", "학생반", "학년반"] },
  { key: "number", label: "번호", marker: "연결번호", aliases: ["번호", "출석번호", "학생출석번호"] },
  { key: "studentName", label: "학생 이름", marker: "연결이름", aliases: ["학생이름", "학생성명", "이름", "성명", "학생명", "자녀이름", "자녀성명"] },
  { key: "relationship", label: "관계", marker: "연결관계", aliases: ["관계", "보호자관계", "학생과관계", "학생과의관계", "자녀와의관계", "학생과의관계선택"] },
  { key: "sender", label: "보내는 분", marker: "연결보내는분", aliases: ["보내는분", "편지보내는분", "보낸사람", "발신인", "서명", "보내는사람"] },
  { key: "body", label: "편지 내용", marker: "연결편지", aliases: ["편지내용", "편지본문", "편지", "졸업편지", "졸업을축하하는편지", "축하메시지", "메시지", "내용", "본문"] },
  { key: "font", label: "글꼴", marker: "연결글꼴", aliases: ["글꼴", "폰트", "서체", "선택한글꼴"] },
  { key: "paper", label: "편지지", marker: "연결편지지", aliases: ["편지지", "편지지양식", "편지지디자인", "편지지선택", "선택한편지지"] },
];
export const CSV_FIELDS = [...FIELD_DEFS,
  { key: "recipient", label: "받는 이", aliases: ["받는이", "받는분", "받는사람", "수신인", "편지첫줄"] },
  { key: "size", label: "편지 크기", aliases: ["편지크기", "편지비율", "편지지크기", "편지지비율"] },
  { key: "timestamp", label: "타임스탬프", aliases: ["타임스탬프", "timestamp", "제출시각", "제출시간"] },
];

const entryPattern = /^entry\.\d{1,15}$/u;
const normalizeKey = (value) => String(value ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const text = (value) => String(value ?? "").replace(/\r\n?/g, "\n");
const oneLine = (value) => text(value).replace(/[\n\t]+/g, " ").trim();
const compoundSurnames = new Set(["남궁", "황보", "제갈", "선우", "독고", "사공", "서문", "동방", "어금", "망절"]);

function givenName(fullName) {
  const name = fullName.normalize("NFC");
  const separated = name.match(/^[가-힣]{1,2}\s+([가-힣]+)$/u);
  if (separated) return separated[1];
  if (!/^[가-힣]{2,}$/u.test(name)) return fullName;
  const surnameLength = name.length > 2 && compoundSurnames.has(name.slice(0, 2)) ? 2 : 1;
  return name.slice(surnameLength);
}

export function letterHeading({ recipient, studentName, nameMatchesRoster }) {
  const custom = oneLine(recipient);
  const name = oneLine(studentName);
  if (custom) return custom;
  if (!name) return "졸업하는 우리 아이에게";
  if (nameMatchesRoster === false) return name;
  const firstName = givenName(name);
  const syllable = firstName.normalize("NFC").at(-1)?.charCodeAt(0);
  const hasFinal = syllable >= 0xAC00 && syllable <= 0xD7A3 && (syllable - 0xAC00) % 28 !== 0;
  return firstName + (hasFinal ? "이에게" : "에게");
}

export function canonicalStyle(raw, options, fallback) {
  const token = normalizeKey(raw);
  const selected = options.find(({ key, title, family }) =>
    token && [key, title, family].some((value) => normalizeKey(value) === token)
  );
  return selected?.key ?? fallback;
}

export function normalizeConfig(raw) {
  const entries = {};
  const used = new Set();
  for (const field of FIELD_DEFS) {
    const entry = String(raw?.[field.key] ?? "").trim().replace(/^(\d+)$/u, "entry.$1");
    if (!entryPattern.test(entry)) continue;
    if (used.has(entry)) return null;
    entries[field.key] = entry;
    used.add(entry);
  }
  return entries.studentId && entries.studentName && entries.relationship && entries.body ? entries : null;
}

export function readPrefill(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error("Google 설문의 미리 채운 링크 전체를 붙여 넣어 주세요.");
  }
  const path = url.pathname.replace(/^\/forms\/u\/\d+\//u, "/forms/");
  if (url.origin !== "https://docs.google.com" || path !== new URL(FORM_ROOT + "/viewform").pathname) {
    throw new Error("현재 연결하려는 설문에서 만든 미리 채운 링크를 입력해 주세요.");
  }
  const pairs = [...new Map([...url.searchParams].filter(([key]) => entryPattern.test(key)))];
  if (!pairs.length) {
    throw new Error("링크에 문항 번호가 없습니다. 미리 채우기 화면에서 예시 답을 입력한 뒤 링크를 만들어 주세요.");
  }
  const proposed = {};
  const values = pairs.map(([, value]) => normalizeKey(value));
  FIELD_DEFS.forEach((field) => {
    const match = values.indexOf(normalizeKey(field.marker));
    if (match !== -1) proposed[field.key] = pairs[match][0];
  });
  if (!proposed.relationship && pairs.some(([id, value]) =>
    id === DEFAULT_ENTRIES.relationship && RELATIONSHIPS.includes(value))) {
    proposed.relationship = DEFAULT_ENTRIES.relationship;
  }
  return { pairs, proposed };
}

export function encodeConfig(config) {
  return btoa(JSON.stringify(config)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

export function decodeConfig(fragment) {
  if (!fragment.startsWith("#form=") || fragment.length > 1500) return null;
  try {
    const value = fragment.slice(6).replaceAll("-", "+").replaceAll("_", "/");
    return normalizeConfig(JSON.parse(atob(value)));
  } catch {
    return null;
  }
}

const META_START = "\n\n〈편지 양식〉\n";
const META_END = "\n〈/편지 양식〉";
const META_LABELS = Object.freeze({
  sender: "보내는 분", font: "글꼴", paper: "편지지", otherRelationship: "기타 관계", recipient: "받는 이", size: "편지 크기",
  submissionId: "편지 ID", revision: "편지 버전",
});

export function splitLetter(value) {
  const body = text(value).trimEnd();
  const start = body.lastIndexOf(META_START);
  if (start === -1 || !body.endsWith(META_END)) return { body };
  const lines = body.slice(start + META_START.length, -META_END.length).split("\n");
  const metadata = {};
  for (const line of lines) {
    const divider = line.indexOf(": ");
    const field = Object.keys(META_LABELS).find((key) => META_LABELS[key] === line.slice(0, divider));
    if (divider < 0 || !field || Object.hasOwn(metadata, field)) return { body };
    metadata[field] = line.slice(divider + 2).trim();
  }
  return { body: body.slice(0, start).trimEnd(), ...metadata };
}

export function formPayload(letter, entries, otherMode = "literal") {
  const payload = new URLSearchParams();
  const values = {
    ...letter,
    font: FONTS.find(({ key }) => key === letter.font)?.title,
    paper: PAPERS.find(({ key }) => key === letter.paper)?.title,
    size: letter.size === "auto" ? "" : LETTER_SIZES.find(({ key }) => key === letter.size)?.label,
  };
  const useOther = values.relationship === "기타" && values.otherRelationship;
  if (!useOther) delete values.otherRelationship;
  const metadata = Object.entries(META_LABELS).filter(([key]) => !entries[key] && values[key])
    .map(([key, label]) => label + ": " + oneLine(values[key]));
  if (metadata.length) values.body = text(values.body).trimEnd() + META_START + metadata.join("\n") + META_END;
  for (const [key, entry] of Object.entries(entries)) {
    if (values[key]) payload.set(entry, key === "body" ? text(values[key]) : oneLine(values[key]));
  }
  if (useOther && otherMode === "custom") {
    payload.set(entries.relationship, "__other_option__");
    payload.set(entries.relationship + ".other_option_response", oneLine(values.otherRelationship));
  }
  return payload;
}

export function parseTable(source, delimiter = ",") {
  const input = source.replace(/^\uFEFF/u, "");
  const output = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const pushRow = () => {
    row.push(cell);
    if (row.some((value) => value.trim())) output.push(row);
    row = [];
    cell = "";
  };

  for (let index = 0; index < input.length; index += 1) {
    const ch = input[index];
    if (quoted) {
      if (ch === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === "") {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[index + 1] === "\n") index += 1;
      pushRow();
    } else {
      cell += ch;
    }
  }
  if (quoted) throw new Error("닫히지 않은 따옴표가 있습니다. 파일 내용이나 붙여넣은 표를 확인해 주세요.");
  if (cell || row.length) pushRow();
  return output;
}

export function parseCsv(source) {
  const output = parseTable(source);
  if (!output.length) throw new Error("제목 행이 있는 Google 설문 응답 CSV를 선택해 주세요.");
  return { headers: output[0].map((value) => value.trim()), rows: output.slice(1) };
}

export function guessColumns(headers) {
  const normalized = headers.map(normalizeKey);
  const used = new Set();
  const columns = {};

  for (const field of CSV_FIELDS) {
    const exact = normalized.findIndex((value, index) => !used.has(index) && field.aliases.includes(value));
    if (exact !== -1) {
      columns[field.key] = exact;
      used.add(exact);
    }
  }

  for (const field of CSV_FIELDS) {
    if (columns[field.key] !== undefined) continue;
    const partial = normalized.findIndex((value, index) =>
      !used.has(index) && field.aliases.some((alias) => alias.length >= 3 && value.includes(alias))
    );
    if (partial !== -1) {
      columns[field.key] = partial;
      used.add(partial);
    }
  }
  return columns;
}

const DEFAULT_SIGNATURES = Object.freeze({
  엄마: "엄마가",
  아빠: "아빠가",
  "함께 (엄마+아빠)": "엄마와 아빠가",
});

export function lettersFromRows(rows, columns) {
  return rows.flatMap((row, index) => {
    const get = (field) => row[columns[field]] ?? "";
    const body = splitLetter(get("body"));
    const studentName = oneLine(get("studentName"));
    if (!studentName || !body.body.trim()) return [];
    const relationship = oneLine(get("relationship"));
    const recordedSender = oneLine(get("sender")) || oneLine(body.sender);
    const defaultSender = Object.hasOwn(DEFAULT_SIGNATURES, relationship) ? DEFAULT_SIGNATURES[relationship] : "";
    const revision = Number(body.revision);
    return [{
      key: String(index),
      submissionId: letterIdOK(body.submissionId) ? body.submissionId : undefined,
      revision: Number.isSafeInteger(revision) && revision >= 1 ? revision : undefined,
      studentName,
      studentId: oneLine(get("studentId")),
      classroom: oneLine(get("classroom")),
      number: oneLine(get("number")),
      relationship,
      otherRelationship: oneLine(body.otherRelationship),
      sender: recordedSender || defaultSender,
      recipient: oneLine(get("recipient")) || oneLine(body.recipient),
      timestamp: oneLine(get("timestamp")),
      body: body.body,
      font: canonicalStyle(get("font").trim() || body.font, FONTS, DEFAULT_FONT),
      paper: canonicalStyle(get("paper").trim() || body.paper, PAPERS, DEFAULT_PAPER),
      size: LETTER_SIZES.find(({ key, label }) => [key, label].includes(oneLine(get("size") || body.size)))?.key ?? "auto",
    }];
  });
}
