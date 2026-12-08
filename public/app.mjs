import { RELATIONSHIPS, DEFAULT_ENTRIES, DEFAULT_FONT, DEFAULT_PAPER, decodeConfig, letterHeading } from "./model.mjs";
import { bodySizeLabel, planLetter, SheetPreview } from "./printing.mjs";
import { byId, on, setStatus, createStyles, copyText, sample, savedFormConfig, showLayoutSize } from "./ui.mjs";

const requestedMode = new URLSearchParams(location.search).get("mode");
const sharedConfig = decodeConfig(location.hash);
const receiptPath = /^\/complete(?:\.html)?\/?$/u;
const parentPath = /^\/parent(?:\.html)?\/?$/u;
const parentOnly = document.documentElement.dataset.view === "parent" || parentPath.test(location.pathname) ||
  receiptPath.test(location.pathname) || requestedMode === "parent" || location.hash.startsWith("#form=");
const activeConfig = () => sharedConfig ?? (parentOnly ? DEFAULT_ENTRIES : savedFormConfig() ?? DEFAULT_ENTRIES);
const initialWritingPath = parentOnly ? "/parent" : location.pathname;
const publicConfigHash = location.hash.startsWith("#form=") ? location.hash : "";
const parentForm = byId("letter-form");
const relationInput = parentForm.elements.namedItem("relationship");
const otherInput = parentForm.elements.namedItem("otherRelationship");
const letterFields = ["studentId", "classroom", "number", "studentName", "relationship", "otherRelationship", "recipient", "body", "sender"];
const parentPreview = new SheetPreview(byId("parent-preview-stage"));
const measureRoot = byId("measure-root");
const parentStyle = { font: DEFAULT_FONT, paper: DEFAULT_PAPER };

relationInput.append(...RELATIONSHIPS.map((relation) => new Option(relation, relation)));

for (const link of document.querySelectorAll('a[href="#write"], a[href="#parent-preview"], a[href="#submit-letter"]')) {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    const target = byId(new URL(link.href).hash.slice(1));
    const returningToForm = target.id === "submit-letter";
    target.scrollIntoView({ block: returningToForm ? "center" : "start" });
    if (returningToForm) target.focus({ preventScroll: true });
  });
}

let receipt;
let editing;
let pendingReference;
let sending = false;
let screen = "write";
let navigationSequence = 0;

function editorValues() {
  const letter = { ...parentStyle };
  for (const key of letterFields) letter[key] = parentForm.elements.namedItem(key).value;
  if (editing?.record.letter.size) letter.size = editing.record.letter.size;
  return letter;
}

function cleanLetter(values) {
  const letter = { ...values };
  for (const key of letterFields) {
    if (key !== "body") letter[key] = (values[key] ?? "").trim();
  }
  if (letter.relationship !== "기타") letter.otherRelationship = "";
  return letter;
}

function readLetter() {
  const letter = cleanLetter(editorValues());
  const original = editing?.record.letter;
  if (original?.studentId === letter.studentId && original.studentName === letter.studentName) {
    letter.nameMatchesRoster = original.nameMatchesRoster;
  }
  return letter;
}

function matchesSavedLetter(values, saved) {
  const letter = cleanLetter(values);
  return [...letterFields, "font", "paper"].every((key) => (letter[key] ?? "") === (saved[key] ?? ""));
}

function hasDraftValues(letter) {
  return letterFields.some((key) => letter[key]) || letter.font !== DEFAULT_FONT || letter.paper !== DEFAULT_PAPER;
}

function draftKey(reference, entries = activeConfig()) {
  return "graduation-letter:draft:v1:" + JSON.stringify([Object.entries(entries).sort(), reference?.id ?? null]);
}

function readDraft(reference) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey(reference)));
    if (!draft?.letter || !letterFields.every((key) => typeof draft.letter[key] === "string")) return null;
    return draft;
  } catch {
    return null;
  }
}

function writeDraft(key, letter, revision) {
  const snapshot = JSON.stringify({ letter, revision });
  try {
    if (hasDraftValues(letter)) sessionStorage.setItem(key, snapshot);
    else sessionStorage.removeItem(key);
  } catch {
    // The current form remains usable when tab storage is unavailable.
  }
  return snapshot;
}

function clearDraft(key, snapshot) {
  try {
    if (snapshot === undefined || sessionStorage.getItem(key) === snapshot) sessionStorage.removeItem(key);
  } catch {
    // Some browsers or private contexts disallow tab storage.
  }
}

function saveCurrentDraft() {
  if (screen === "write" && !sending) writeDraft(draftKey(editing?.reference), editorValues(), editing?.baseRevision);
}

let previewSequence = 0;
let previewTimer;
async function showParentPreview() {
  const sequence = ++previewSequence;
  const letter = readLetter();
  const demo = !letter.studentName && !letter.recipient && !letter.body && !letter.sender;
  const layout = await planLetter(demo ? { ...sample, studentName: "", ...parentStyle } : letter, measureRoot);
  if (sequence !== previewSequence) return;
  parentPreview.update(layout);
  showLayoutSize("parent-size-tag", layout.format.layout);
  byId("parent-preview-caption").textContent = demo
    ? "예시 편지 · 입력하면 여기에 표시됩니다."
    : "1장 · 본문 " + bodySizeLabel(layout.format);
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
}

function showOtherField() {
  const other = relationInput.value === "기타";
  byId("other-relationship-field").hidden = !other;
  otherInput.disabled = !other;
  otherInput.required = other;
}

function updateForm() {
  const { length } = parentForm.elements.namedItem("body").value;
  byId("char-count").textContent = length.toLocaleString("ko-KR") + " / 4,000자";
  byId("write-title").textContent = editing ? "편지 수정하기" : "편지 쓰기";
  byId("submit-letter").textContent = editing ? "수정 내용 저장하기" : "편지 제출하기";
  byId("cancel-edit").hidden = !editing;
  setStatus("form-status");
  showOtherField();
}

const parentOptions = createStyles(byId("parent-styles"), "parent", (type, value) => {
  parentStyle[type] = value;
  saveCurrentDraft();
  showParentPreview();
});
parentOptions.update(parentStyle);
relationInput.addEventListener("change", showOtherField);

parentForm.addEventListener("input", () => {
  updateForm();
  saveCurrentDraft();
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

const referenceCache = new Map();
const referenceKey = (id) => "graduation-letter:receipt:" + id;
function remember(reference) {
  referenceCache.set(reference.id, reference);
  try {
    sessionStorage.setItem(referenceKey(reference.id), JSON.stringify(reference));
  } catch {
    // A tab without storage can still edit while this page stays open.
  }
}

function findReference(id) {
  if (!id) return null;
  if (referenceCache.has(id)) return referenceCache.get(id);
  try {
    return JSON.parse(sessionStorage.getItem(referenceKey(id)));
  } catch {
    return null;
  }
}

function createReference() {
  if (pendingReference) return pendingReference;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  pendingReference = { id: crypto.randomUUID(), token };
  remember(pendingReference);
  history.replaceState({ ...history.state, pending: pendingReference.id }, "", location.href);
  return pendingReference;
}

function navigate(page, reference, replace = false) {
  const address = new URL(page === "receipt" ? "/complete" : initialWritingPath, location.origin);
  if (page === "edit") address.searchParams.set("edit", "1");
  address.hash = publicConfigHash;
  history[replace ? "replaceState" : "pushState"](reference ? { page, id: reference.id } : { page }, "", address);
}

let teacherView;
let teacherButton;
let teacherOnOpen;
function reveal(view) {
  screen = view;
  byId("parent-view").hidden = view !== "write";
  byId("receipt-view").hidden = view !== "receipt";
  if (teacherView) teacherView.hidden = view !== "teacher";
  if (teacherButton) {
    teacherButton.hidden = view === "receipt";
    teacherButton.textContent = view === "teacher" ? "편지 쓰기" : "교사 모드";
  }
}

function presentEditor(working = null, scroll = false, draft = readDraft(working?.reference)) {
  navigationSequence += 1;
  editing = working && { ...working, baseRevision: draft?.revision ?? working.record.revision };
  pendingReference = null;
  parentForm.reset();
  const letter = draft?.letter ?? working?.record.letter ?? {};
  for (const name of letterFields) {
    parentForm.elements.namedItem(name).value = letter[name] ?? "";
  }
  parentStyle.font = letter.font ?? DEFAULT_FONT;
  parentStyle.paper = letter.paper ?? DEFAULT_PAPER;
  parentOptions.update(parentStyle);
  refreshParentConfig();
  updateForm();
  if (draft) {
    const stale = working && editing.baseRevision !== working.record.revision;
    setStatus("form-status", stale
      ? "초안을 복구했습니다. 다른 화면에서 먼저 편지를 수정했습니다. 내용을 복사한 뒤 수정 취소를 눌러 저장된 편지를 확인해 주세요."
      : "이 탭에 임시 저장한 초안을 불러왔습니다.", Boolean(stale));
  }
  reveal("write");
  showParentPreview();
  if (scroll) byId("write").scrollIntoView({ block: "start" });
}

function presentReceipt(reference, record = null) {
  receipt = record ? { reference, record } : null;
  editing = null;
  reveal("receipt");
  byId("receipt-review").disabled = !record;
  byId("receipt-edit").disabled = !record;
  byId("receipt-description").textContent = record
    ? record.letter.studentName + " 학생에게 전할 편지를 받았습니다. 예쁜 편지지에 인쇄해 전하겠습니다."
    : "작성한 편지를 다시 확인하고 수정할 수 있습니다.";
  setStatus("receipt-status");
  byId("receipt-view").focus();
  window.scrollTo(0, 0);
}

const submitMessages = {
  invalid: "입력한 내용을 확인해 주세요.",
  storage: "편지를 저장하는 중 문제가 발생했습니다. 작성한 내용은 이 화면에 남아 있습니다.",
  conflict: "이 편지가 다른 화면에서 수정되었습니다. 수정 취소 후 저장된 편지를 다시 확인해 주세요.",
  missing: "이 탭에서 작성한 편지 정보를 찾을 수 없습니다.",
};

async function requestLetter(payload) {
  try {
    const response = await fetch("/api/submit", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => null);
    return response.ok && result?.ok && result.record
      ? { record: result.record }
      : { code: result?.code ?? "storage" };
  } catch {
    return { code: "storage" };
  }
}

async function readReceipt(reference) {
  const sequence = ++navigationSequence;
  presentReceipt(reference);
  if (!reference) {
    setStatus("receipt-status", submitMessages.missing);
    return;
  }
  setStatus("receipt-status", "저장한 편지를 불러오고 있습니다…");
  const result = await requestLetter({ action: "read", reference });
  if (navigationSequence !== sequence) return;
  if (result.record) presentReceipt(reference, result.record);
  else setStatus("receipt-status", submitMessages[result.code] ?? submitMessages.storage, true);
}

function moveDraftToEdit(reference, record, key) {
  const draft = { letter: editorValues(), revision: record.revision };
  writeDraft(draftKey(reference), draft.letter, draft.revision);
  clearDraft(key);
  navigate("edit", reference, true);
  presentEditor({ reference, record }, true, draft);
  setStatus("form-status", "먼저 접수된 편지를 찾았습니다. 지금 입력한 내용은 수정 화면에 남아 있습니다.");
}

async function restorePage() {
  const state = history.state;
  if (receiptPath.test(location.pathname)) {
    await readReceipt(findReference(state?.id));
    return;
  }
  const editReference = state?.page === "edit" && findReference(state.id);
  if (editReference) {
    const reference = editReference;
    const sequence = ++navigationSequence;
    const draft = readDraft(reference);
    const result = await requestLetter({ action: "read", reference });
    if (navigationSequence !== sequence) return;
    if (result.record) {
      if (draft && draft.revision !== result.record.revision && matchesSavedLetter(draft.letter, result.record.letter)) {
        clearDraft(draftKey(reference));
        navigate("receipt", reference, true);
        presentReceipt(reference, result.record);
      } else {
        presentEditor({ reference, record: result.record }, true, draft);
      }
    } else if (draft && Number.isSafeInteger(draft.revision)) {
      presentEditor({ reference, record: draft }, true, draft);
      setStatus("form-status", "임시 저장한 초안을 불러왔습니다. 서버에 저장된 편지를 확인하지 못했습니다.", true);
    } else {
      navigate("receipt", reference, true);
      await readReceipt(reference);
    }
    return;
  }
  presentEditor();
  if (state?.pending) {
    pendingReference = findReference(state.pending);
    if (!pendingReference) return;
    const reference = pendingReference;
    const sequence = navigationSequence;
    const result = await requestLetter({ action: "read", reference });
    if (sequence === navigationSequence && screen === "write" && !sending && result.record) {
      const values = editorValues();
      const key = draftKey();
      if (hasDraftValues(values) && !matchesSavedLetter(values, result.record.letter)) {
        moveDraftToEdit(reference, result.record, key);
      } else {
        clearDraft(key);
        navigate("receipt", reference, true);
        presentReceipt(reference, result.record);
      }
    }
  }
}

parentForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (sending || screen !== "write") return;
  const letter = readLetter();
  const missing = [...parentForm.querySelectorAll("[required]")].find((input) => !input.disabled && !letter[input.name]?.trim());
  if (missing) {
    setStatus("form-status", "필수 항목을 빠짐없이 작성해 주세요.", true);
    missing.focus();
    return;
  }
  const currentEdit = editing;
  let reference;
  try {
    reference = currentEdit?.reference ?? createReference();
  } catch {
    setStatus("form-status", "보안 연결이 된 배포 주소에서 편지를 제출해 주세요.", true);
    return;
  }
  const entries = activeConfig();
  const key = draftKey(currentEdit?.reference, entries);
  const snapshot = writeDraft(key, editorValues(), currentEdit?.baseRevision);
  sending = true;
  const sequence = navigationSequence;
  const controls = [...parentForm.elements].filter((input) => !input.disabled);
  controls.forEach((input) => { input.disabled = true; });
  setStatus("form-status", currentEdit ? "수정한 편지를 저장하고 있습니다…" : "편지를 보내고 있습니다…");

  try {
    const result = await requestLetter({
      action: currentEdit ? "update" : "create",
      reference, letter, entries, revision: currentEdit?.baseRevision,
    });
    const earlierSubmission = !currentEdit && result.record && !matchesSavedLetter(letter, result.record.letter);
    if (result.record && !earlierSubmission) clearDraft(key, snapshot);
    if (sequence !== navigationSequence) return;
    if (!result.record) {
      setStatus("form-status", submitMessages[result.code] ?? submitMessages.storage, true);
      return;
    }
    if (earlierSubmission) {
      moveDraftToEdit(reference, result.record, key);
      return;
    }
    if (!currentEdit) history.replaceState({ page: "write" }, "", location.href);
    pendingReference = null;
    navigate("receipt", reference);
    presentReceipt(reference, result.record);
  } finally {
    sending = false;
    controls.forEach((input) => { input.disabled = false; });
    showOtherField();
  }
});

function newLetter() {
  clearDraft(draftKey());
  navigate("write");
  presentEditor(null, true);
}

on("receipt-new", "click", newLetter);
on("receipt-edit", "click", () => {
  if (!receipt) return;
  navigate("edit", receipt.reference);
  presentEditor(receipt, true);
});
on("cancel-edit", "click", async () => {
  if (!editing) return;
  const reference = editing.reference;
  clearDraft(draftKey(reference));
  navigate("receipt", reference);
  await readReceipt(reference);
});

const reviewDialog = byId("receipt-review-dialog");
on("receipt-review", "click", () => {
  if (!receipt) return;
  const { letter } = receipt.record;
  byId("receipt-letter-to").textContent = letterHeading(letter);
  byId("receipt-letter-body").textContent = letter.body;
  byId("receipt-letter-from").textContent = letter.sender;
  reviewDialog.showModal();
});
on("receipt-review-close", "click", () => reviewDialog.close());
window.addEventListener("popstate", () => {
  if (reviewDialog.open) reviewDialog.close();
  restorePage();
});

async function mountTeacher() {
  for (const id of ["teacher-dashboard", "teacher-tools"]) {
    const template = byId(id);
    template.replaceWith(template.content);
  }
  const { startTeacherMode } = await import("./teacher.mjs");
  teacherOnOpen = startTeacherMode(refreshParentConfig);
  teacherView = byId("teacher-view");
  teacherButton = byId("teacher-toggle");
  teacherButton.hidden = screen === "receipt";
  const showTeacher = () => {
    if (sending) return;
    reveal("teacher");
    window.scrollTo(0, 0);
    teacherOnOpen();
  };
  teacherButton.addEventListener("click", () => {
    if (screen === "teacher") {
      reveal("write");
      window.scrollTo(0, 0);
    } else showTeacher();
  });
  if (requestedMode === "teacher") showTeacher();
}

on("home", "click", () => {
  if (screen === "receipt") newLetter();
  else {
    reveal("write");
    window.scrollTo(0, 0);
  }
});

if (parentOnly) {
  for (const id of ["teacher-dashboard", "teacher-tools", "teacher-toggle"]) byId(id)?.remove();
}
restorePage();
if (!parentOnly) mountTeacher();
