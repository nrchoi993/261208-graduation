import { RELATIONSHIPS, DEFAULT_ENTRIES, DEFAULT_FONT, DEFAULT_PAPER, decodeConfig } from "./model.mjs";
import { planLetter, SheetPreview } from "./printing.mjs";
import { byId, on, setStatus, createStyles, copyText, sample, savedFormConfig, showLayoutSize } from "./ui.mjs";

const requestedMode = new URLSearchParams(location.search).get("mode");
const sharedConfig = decodeConfig(location.hash);
const parentPath = /^\/parent(?:\.html)?\/?$/u.test(location.pathname);
const parentOnly = document.documentElement.dataset.view === "parent" || parentPath ||
  requestedMode === "parent" || location.hash.startsWith("#form=");
const activeConfig = () => sharedConfig ?? (parentOnly ? DEFAULT_ENTRIES : savedFormConfig() ?? DEFAULT_ENTRIES);
const parentForm = byId("letter-form");
const relationInput = parentForm.elements.namedItem("relationship");
const otherInput = parentForm.elements.namedItem("otherRelationship");
const parentPreview = new SheetPreview(byId("parent-preview-stage"));
const measureRoot = byId("measure-root");
const parentStyle = { font: DEFAULT_FONT, paper: DEFAULT_PAPER };

relationInput.append(...RELATIONSHIPS.map((relation) => new Option(relation, relation)));

for (const link of document.querySelectorAll('a[href="#write"], a[href="#parent-preview"]')) {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    byId(new URL(link.href).hash.slice(1)).scrollIntoView({ block: "start" });
  });
}

function readLetter() {
  const letter = { ...parentStyle };
  for (const key of ["studentId", "classroom", "number", "studentName", "relationship", "sender"]) {
    letter[key] = parentForm.elements.namedItem(key).value.trim();
  }
  letter.otherRelationship = relationInput.value === "기타" ? otherInput.value.trim() : "";
  letter.body = parentForm.elements.namedItem("body").value;
  return letter;
}

let previewSequence = 0;
let previewTimer;
async function showParentPreview(resetPage = false) {
  const sequence = ++previewSequence;
  const letter = readLetter();
  const demo = !letter.studentName && !letter.body && !letter.sender;
  const layout = await planLetter(demo ? { ...sample, studentName: "", ...parentStyle } : letter, measureRoot);
  if (sequence !== previewSequence) return;
  parentPreview.update(layout, resetPage);
  showLayoutSize("parent-size-tag", layout.format.layout);
  byId("parent-preview-caption").textContent = demo
    ? "예시 편지 · 입력하면 여기에 표시됩니다."
    : layout.pages.length + "장 · 본문 " + layout.format.bodyPt + "pt";
  byId("parent-preview-tip").textContent = layout.fontLoaded
    ? ""
    : "선택한 글꼴을 불러올 수 없어 기본 글꼴로 표시합니다.";
}

function refreshParentConfig() {
  const entries = activeConfig();
  for (const [fieldId, key] of [
    ["student-id-field", "studentId"], ["classroom-field", "classroom"], ["number-field", "number"],
  ]) {
    const visible = Boolean(entries[key]);
    byId(fieldId).hidden = !visible;
    const input = parentForm.elements.namedItem(key);
    input.disabled = !visible;
    input.required = visible;
  }
  setStatus("form-status");
}

function showOtherField() {
  const other = relationInput.value === "기타";
  byId("other-relationship-field").hidden = !other;
  otherInput.disabled = !other;
  otherInput.required = other;
}

const parentOptions = createStyles(byId("parent-styles"), "parent", (type, value) => {
  parentStyle[type] = value;
  setStatus("form-status");
  showParentPreview();
});
parentOptions.update(parentStyle);
relationInput.addEventListener("change", showOtherField);

parentForm.addEventListener("input", () => {
  const body = parentForm.elements.namedItem("body");
  byId("char-count").textContent = body.value.length.toLocaleString("ko-KR") + " / 4,000자";
  setStatus("form-status");
  previewSequence += 1;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => showParentPreview(), 100);
});

on("copy-letter", "click", async () => {
  const { body } = readLetter();
  if (!body.trim()) {
    setStatus("form-status", "복사할 편지 내용을 먼저 적어 주세요.", true);
    return;
  }
  setStatus("form-status", await copyText(body)
    ? "편지 내용을 복사했습니다."
    : "편지 내용 입력란의 글을 직접 선택해 복사해 주세요.");
});

const submitMessages = {
  invalid: "입력한 내용을 확인해 주세요.",
  unavailable: "편지 접수 연결을 열 수 없습니다. 작성한 편지는 화면에 남아 있습니다.",
  rejected: "편지를 접수하지 못했습니다. 입력한 내용과 관계를 확인해 주세요.",
  unknown: "접수 결과를 확인하지 못했습니다. 작성한 내용은 이 화면에 남아 있습니다. 잠시 후 담임교사에게 확인해 주세요.",
};

let sending = false;
let submitted = false;
parentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (sending || submitted) return;
  const letter = readLetter();
  const missing = [...parentForm.querySelectorAll("[required]")].find((input) => !input.disabled && !letter[input.name]?.trim());
  if (missing) {
    setStatus("form-status", "필수 항목을 빠짐없이 작성해 주세요.", true);
    missing.focus();
    return;
  }

  sending = true;
  const controls = [...parentForm.elements].filter((input) => !input.disabled);
  controls.forEach((input) => { input.disabled = true; });
  setStatus("form-status", "편지를 보내고 있습니다…");

  try {
    const response = await fetch("/api/submit", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ letter, entries: activeConfig() }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || result?.ok !== true) {
      setStatus("form-status", submitMessages[result?.code] ?? submitMessages.unknown, true);
      return;
    }
    submitted = true;
    parentForm.hidden = true;
    const confirmation = byId("submission-confirmation");
    confirmation.hidden = false;
    confirmation.focus();
  } catch {
    setStatus("form-status", submitMessages.unknown, true);
  } finally {
    sending = false;
    if (!submitted) controls.forEach((input) => { input.disabled = false; });
  }
});

async function mountTeacher() {
  for (const id of ["teacher-dashboard", "teacher-tools"]) {
    const template = byId(id);
    template.replaceWith(template.content);
  }
  const { startTeacherMode } = await import("./teacher.mjs");
  startTeacherMode(refreshParentConfig);

  const button = byId("teacher-toggle");
  const teacherView = byId("teacher-view");
  const showView = (teacher) => {
    teacherView.hidden = !teacher;
    byId("parent-view").hidden = teacher;
    button.textContent = teacher ? "편지 쓰기" : "교사 모드";
    window.scrollTo(0, 0);
  };
  button.hidden = false;
  button.addEventListener("click", () => showView(teacherView.hidden));
  on("home", "click", () => showView(false));
  if (requestedMode === "teacher") showView(true);
}

refreshParentConfig();
showOtherField();
showParentPreview(true);

if (parentOnly) {
  for (const id of ["teacher-dashboard", "teacher-tools", "teacher-toggle"]) byId(id)?.remove();
  on("home", "click", () => window.scrollTo(0, 0));
} else {
  mountTeacher();
}
