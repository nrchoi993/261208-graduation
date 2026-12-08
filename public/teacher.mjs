import { FORM_URL, FIELD_DEFS, CSV_FIELDS, DEFAULT_ENTRIES, FONTS, PAPERS, RELATIONSHIPS, LETTER_SIZES, readPrefill, normalizeConfig, encodeConfig, parseCsv, guessColumns, lettersFromRows } from "./model.mjs";
import { bodySizeLabel, planLetter, renderPrintPage, SheetPreview } from "./printing.mjs";
import { downloadPng, letterPng } from "./letter-image.mjs";
import { parseRoster, formatRoster, guardianLabel, matchRoster, matchesRosterName } from "./roster.mjs";
import { responseTime, formatResponseTime } from "./response-time.mjs";
import { byId, on, node, setStatus, createStyles, copyText, sample, savedFormConfig, saveFormConfig, showLayoutSize } from "./ui.mjs";

const teacherPreview = new SheetPreview(byId("teacher-preview-stage"));
const measureRoot = byId("measure-root");
let onConfigChange;

const settingsDialog = byId("settings");
const entryInputs = {};
const markerList = byId("marker-list");
for (const { key, label, marker } of FIELD_DEFS) {
  const field = node("label", label);
  const input = node("input");
  input.autocomplete = "off";
  input.placeholder = "entry 번호";
  input.setAttribute("list", "discovered-entries");
  field.append(input);
  byId("entry-fields").append(field);
  entryInputs[key] = input;

  const markerRow = node("div");
  markerRow.append(document.createTextNode(label + " "), node("b", marker));
  markerList.append(markerRow);
}
byId("settings-form-link").href = FORM_URL;

function refreshSettings() {
  const localConfig = savedFormConfig();
  for (const [key, input] of Object.entries(entryInputs)) input.value = (localConfig ?? DEFAULT_ENTRIES)[key] ?? "";
  byId("clear-config").disabled = !localConfig;
  const share = byId("share-settings");
  const hosted = /^https?:$/u.test(location.protocol);
  share.hidden = !hosted;
  if (hosted) {
    const link = new URL("/parent", location.href);
    link.hash = localConfig ? "form=" + encodeConfig(localConfig) : "";
    byId("parent-url").value = link.toString();
  }
}

on("settings-open", "click", () => {
  setStatus("settings-status");
  refreshSettings();
  settingsDialog.showModal();
});
on("settings-close", "click", () => settingsDialog.close());
on("prefill-read", "click", () => {
  try {
    const { pairs, proposed } = readPrefill(byId("prefill-url").value);
    const datalist = byId("discovered-entries");
    datalist.replaceChildren(...pairs.map(([entry, example]) => new Option(example.slice(0, 36), entry)));
    const examples = byId("entry-examples");
    examples.replaceChildren(...pairs.map(([entry, example]) => node("li", entry + " · " + example.slice(0, 36))));
    examples.hidden = false;
    for (const [key, input] of Object.entries(entryInputs)) input.value = proposed[key] ?? "";
    setStatus("settings-status", pairs.length + "개 문항 번호를 읽었습니다. 각 문항의 연결을 확인해 주세요.");
  } catch (error) {
    setStatus("settings-status", error.message, true);
  }
});
on("save-config", "click", () => {
  const raw = Object.fromEntries(Object.entries(entryInputs).map(([key, input]) => [key, input.value]));
  const entries = normalizeConfig(raw);
  const filled = Object.values(raw).filter((value) => value.trim()).length;
  if (!entries || Object.keys(entries).length !== filled) {
    setStatus("settings-status", "학번, 이름, 관계, 내용의 문항 번호를 입력해 주세요. 같은 번호는 한 번만 사용할 수 있습니다.", true);
    return;
  }
  const stored = saveFormConfig(entries);
  refreshSettings();
  onConfigChange();
  const message = location.protocol === "file:"
    ? "이 화면에서 설문을 연결했습니다. 학부모용 링크는 배포 주소에서 연결 후 복사할 수 있습니다."
    : stored ? "연결을 저장했습니다. 위에서 학부모용 링크를 복사하세요." : "현재 탭에서 연결했습니다. 위에서 학부모용 링크를 복사하세요.";
  setStatus("settings-status", message);
});
on("clear-config", "click", () => {
  saveFormConfig(null);
  refreshSettings();
  onConfigChange();
  setStatus("settings-status", "보내 주신 설문의 기본 연결로 돌아갔습니다.");
});
on("copy-parent-url", "click", async () => {
  const input = byId("parent-url");
  const copied = await copyText(input.value, settingsDialog);
  if (!copied) input.select();
  setStatus("settings-status", copied ? "학부모용 작성 링크를 복사했습니다." : "선택된 링크를 직접 복사해 주세요.");
});

const rosterKey = "graduation-letter-roster-v1";
const rosterDialog = byId("roster-dialog");
const rosterStates = { submitted: "제출", missing: "미제출", review: "확인 필요", unchecked: "응답 미확인" };
let roster = [];
let rosterRevision = 0;
let editRosterRevision = 0;
let authGeneration = 0;
let cloudGeneration = 0;
let importedCsv;
let responseSource;
let responseRead = 0;
let rosterRead = 0;
let rosterReport;
let letters = [];
let currentKey;
let viewedVersion;
let historyGeneration = 0;
let csvVersions = new Map();
let teacherStamp = 0;
let columnControls = {};
const selectedKeys = new Set();
const overrides = new Map();
const styleOptions = createStyles(byId("teacher-style-options"), "teacher", (type, value) => {
  overrides.set(currentKey, { ...overrides.get(currentKey), [type]: value });
  showTeacherPreview();
});
const currentLetter = () => letters.find((letter) => letter.key === currentKey);
const displayedLetter = () => viewedVersion ?? currentLetter();
const styled = (letter) => ({
  ...letter,
  ...(letter === viewedVersion ? undefined : overrides.get(letter.key)),
  nameMatchesRoster: responseSource?.kind === "sample" || matchesRosterName(roster, letter),
});

function cloudLetter({ letter, ...record }) {
  return { ...letter, ...record, key: record.id };
}

function writerLabel(letter) {
  const relation = guardianLabel(letter);
  const sender = letter.sender?.trim();
  return sender && sender !== relation && !relation.endsWith(" · " + sender)
    ? relation + " · " + sender
    : relation;
}

function closeHistory() {
  historyGeneration += 1;
  viewedVersion = undefined;
  byId("letter-history-toggle").setAttribute("aria-expanded", "false");
  byId("letter-history").hidden = true;
  byId("letter-versions").replaceChildren();
  setStatus("history-status");
}

function selectLetter(key) {
  currentKey = key;
  closeHistory();
  setStatus("letter-action-status");
  setStatus("print-status");
  showTeacherPreview();
}

async function fileText(file) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("euc-kr").decode(bytes);
  }
}

function renderRosterRows() {
  const filter = byId("roster-filter").value;
  const rows = rosterReport.records.filter((student) => filter === "all" || filter === student.state);
  const list = byId("roster-rows");
  list.replaceChildren();
  for (const student of rows) {
    const row = node("tr");
    const nameCell = node("td");
    if (student.letters.length) {
      const open = node("button", student.studentName, "button plain small");
      open.type = "button";
      open.setAttribute("aria-label", student.studentName + " 학생 편지 보기");
      open.addEventListener("click", () => {
        byId("letter-search").value = student.studentId;
        selectLetter(student.letters[0].key);
        renderRows();
        byId("teacher-workspace").scrollIntoView({ block: "start" });
      });
      nameCell.append(open);
    } else {
      nameCell.textContent = student.studentName;
    }
    const badge = node("span", rosterStates[student.state], "roster-state");
    badge.dataset.state = student.state;
    const stateCell = node("td");
    stateCell.append(badge);
    if (student.conflicts && student.state === "submitted") {
      stateCell.append(node("div", "별도 확인 " + student.conflicts + "건", "hint"));
    }
    const writers = [...new Set(student.letters.map(writerLabel))];
    row.append(node("td", student.studentId), nameCell, stateCell, node("td", writers.join(" / ") || "—"));
    list.append(row);
  }
  if (!rows.length) {
    const row = node("tr");
    const cell = node("td", "이 상태에 해당하는 학생이 없습니다.", "hint");
    cell.colSpan = 4;
    row.append(cell);
    list.append(row);
  }
}

function refreshRoster() {
  const cloud = responseSource?.kind === "cloud";
  const ready = cloud || (responseSource?.kind === "csv" && responseSource.hasStudentIds);
  rosterReport = matchRoster(roster, ready ? letters : [], ready);
  byId("roster-overview").hidden = !roster.length;
  byId("roster-summary").textContent = roster.length
    ? roster.length + "명 등록 · 기기 간 공유"
    : "학번과 이름을 먼저 등록해 주세요.";
  if (!roster.length) return;
  byId("roster-data-status").textContent = cloud ? "웹앱에 접수된 편지 기준"
    : ready ? "불러온 응답 CSV 기준 · " + responseSource.fileName
      : responseSource?.kind === "csv" ? "응답 CSV의 학번 열을 연결하면 제출 현황을 확인할 수 있습니다."
        : "받은 편지를 불러오면 제출 여부를 확인할 수 있습니다.";
  const { counts, unmatchedKeys } = rosterReport;
  const metrics = ready
    ? [["등록", roster.length + "명"], ["제출", counts.submitted + "명"], ["미제출", counts.missing + "명"],
      ["확인 필요", counts.review + "명"], ["명렬 확인 응답", unmatchedKeys.size + "건"]]
    : [["등록", roster.length + "명"], ["응답 미확인", roster.length + "명"]];
  byId("roster-metrics").replaceChildren(...metrics.map(([label, value]) => {
    const item = node("span");
    item.append(document.createTextNode(label), node("b", value));
    return item;
  }));
  renderRosterRows();
}

on("roster-filter", "change", renderRosterRows);
on("roster-open", "click", () => {
  rosterRead += 1;
  editRosterRevision = rosterRevision;
  byId("roster-input").value = formatRoster(roster);
  setStatus("roster-form-status");
  rosterDialog.showModal();
});
on("roster-close", "click", () => rosterDialog.close());
on("roster-file", "change", async (event) => {
  const input = event.currentTarget;
  const file = input.files[0];
  if (!file) return;
  input.value = "";
  const request = ++rosterRead;
  try {
    const data = await fileText(file);
    if (request !== rosterRead || !rosterDialog.open) return;
    byId("roster-input").value = data;
    setStatus("roster-form-status", "파일에서 읽었습니다. 학번과 이름을 확인한 뒤 명렬을 저장하세요.");
  } catch {
    if (request === rosterRead) setStatus("roster-form-status", "명렬 파일을 읽을 수 없습니다.", true);
  }
});
on("roster-save", "click", async () => {
  const button = byId("roster-save");
  if (button.disabled) return;
  let students;
  try {
    students = parseRoster(byId("roster-input").value);
  } catch (error) {
    setStatus("roster-form-status", error.message, true);
    return;
  }

  button.disabled = true;
  setStatus("roster-form-status", "명렬을 저장하고 있습니다…");
  const auth = authGeneration;
  const result = await teacherRequest({ action: "roster", students, revision: editRosterRevision });
  button.disabled = false;
  if (auth !== authGeneration) return;
  if (result.code === "login") {
    lockTeacher("교사 로그인이 만료되었습니다. 다시 로그인해 주세요.");
    return;
  }
  if (!result.ok) {
    setStatus("roster-form-status", result.code === "conflict"
      ? "다른 기기에서 명렬이 먼저 수정되었습니다. 편집 내용을 복사한 뒤 목록을 새로고침해 주세요."
      : loginMessages[result.code] ?? "명렬을 저장하지 못했습니다. 학번과 이름을 확인해 주세요.", true);
    return;
  }
  roster = result.roster.students;
  rosterRevision = result.roster.revision;
  byId("roster-filter").value = "all";
  refreshRoster();
  renderRows();
  showTeacherPreview();
  rosterDialog.close();
});

function studentReference(letter) {
  return [letter.studentId, letter.classroom && letter.classroom + (/반$/u.test(letter.classroom) ? "" : "반"),
    letter.number && letter.number + (/번$/u.test(letter.number) ? "" : "번")].filter(Boolean).join(" ");
}

const normalizeSearch = (value) => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
const matchesSearch = (letter, term) =>
  normalizeSearch(studentReference(letter) + letter.studentName + writerLabel(letter)).includes(term);

function visibleLetters() {
  const term = normalizeSearch(byId("letter-search").value);
  return letters.filter((letter) => matchesSearch(letter, term));
}

function syncSelection() {
  const visible = visibleLetters();
  const count = visible.filter((letter) => selectedKeys.has(letter.key)).length;
  const all = byId("select-visible");
  all.disabled = visible.length === 0;
  all.checked = count > 0 && count === visible.length;
  all.indeterminate = count > 0 && count < visible.length;
  byId("print-selected").disabled = selectedKeys.size === 0;
  byId("print-selected").textContent = selectedKeys.size ? "선택 출력 (" + selectedKeys.size + ")" : "선택 출력";
  byId("print-all").disabled = letters.length === 0;
  byId("print-all").textContent = letters.length ? "모두 출력 (" + letters.length + ")" : "모두 출력";
}

function renderRows() {
  const list = byId("letter-rows");
  const visible = visibleLetters();
  list.replaceChildren();
  for (const letter of visible) {
    const row = node("div", undefined, "letter-row");
    row.dataset.key = letter.key;
    const checkbox = node("input");
    checkbox.type = "checkbox";
    checkbox.checked = selectedKeys.has(letter.key);
    checkbox.setAttribute("aria-label", letter.studentName + " 학생 · " + writerLabel(letter) + " 편지 선택");
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedKeys.add(letter.key);
      else selectedKeys.delete(letter.key);
      syncSelection();
    });
    const button = node("button");
    button.type = "button";
    const reference = studentReference(letter);
    if (reference) button.append(node("span", reference));
    button.append(node("b", letter.studentName));
    button.append(node("span", writerLabel(letter)));
    if (letter.versionCount > 1) button.append(node("span", "버전 " + letter.versionCount, "version-count"));
    if (roster.length && rosterReport.unmatchedKeys.has(letter.key)) {
      button.append(node("span", "명렬 확인", "unmatched-mark"));
    }
    button.addEventListener("click", () => {
      selectLetter(letter.key);
      refreshCurrentRow();
    });
    row.append(checkbox, button);
    list.append(row);
  }
  if (!visible.length) list.append(node("p", "검색 결과가 없습니다.", "hint"));
  refreshCurrentRow();
  syncSelection();
  const totals = visible.length === letters.length
    ? "응답 " + letters.length + "건" : "검색 " + visible.length + "건 · 전체 " + letters.length + "건";
  const unmatched = roster.length ? rosterReport.unmatchedKeys.size : 0;
  byId("letter-totals").textContent = totals + (unmatched ? " · 명렬 확인 " + unmatched + "건 포함" : "");
}

function refreshCurrentRow() {
  for (const row of byId("letter-rows").children) {
    const isCurrent = row.dataset.key === currentKey;
    row.classList.toggle("current", isCurrent);
    row.querySelector("button")?.setAttribute("aria-pressed", String(isCurrent));
  }
}

async function showTeacherPreview() {
  const selected = displayedLetter();
  if (!selected) return;
  const stamp = ++teacherStamp;
  const letter = styled(selected);
  const cloud = responseSource?.kind === "cloud";
  const hasHistory = cloud || responseSource?.kind === "csv";
  byId("letter-management").hidden = !hasHistory;
  byId("letter-history-toggle").textContent = "버전 기록" +
    (currentLetter().versionCount > 1 ? " (" + currentLetter().versionCount + ")" : "");
  byId("letter-edit-open").hidden = !cloud || Boolean(viewedVersion);
  byId("letter-delete-open").hidden = !cloud || Boolean(viewedVersion);
  byId("teacher-styles").hidden = Boolean(viewedVersion);
  styleOptions.update(letter);
  byId("reset-style").disabled = !overrides.has(currentKey);
  const layout = await planLetter(letter, measureRoot);
  if (stamp !== teacherStamp) return;
  teacherPreview.update(layout);
  showLayoutSize("teacher-size-tag", layout.format.layout);
  byId("teacher-preview-caption").textContent = letter.studentName + " · " + writerLabel(letter) + " · " +
    "1장 · 본문 " + bodySizeLabel(layout.format) + (viewedVersion ? " · 이전 버전" : "");
  byId("teacher-preview-tip").textContent = layout.fontLoaded
    ? "A4에 배치하면 세 비율 모두 180mm 폭으로 출력됩니다."
    : "선택한 글꼴을 불러올 수 없어 기본 글꼴로 표시합니다.";
}

function loadLetters(records, source, focusId) {
  teacherStamp += 1;
  closeHistory();
  const keepSelection = source?.kind === "cloud" && responseSource?.kind === "cloud";
  letters = records;
  responseSource = source;
  if (source?.kind !== "csv") csvVersions.clear();
  if (!keepSelection) {
    currentKey = letters[0]?.key;
    overrides.clear();
    selectedKeys.clear();
    byId("letter-search").value = "";
  } else {
    const present = new Set(letters.map(({ key }) => key));
    if (!present.has(currentKey)) currentKey = letters[0]?.key;
    for (const key of selectedKeys) if (!present.has(key)) selectedKeys.delete(key);
    for (const key of overrides.keys()) if (!present.has(key)) overrides.delete(key);
  }
  if (focusId) currentKey = letters.find((letter) => letter.id === focusId)?.key ?? currentKey;
  byId("teacher-workspace").hidden = letters.length === 0;
  byId("roster-filter").value = "all";
  setStatus("print-status");
  setStatus("letter-action-status");
  refreshRoster();
  renderRows();
  showTeacherPreview();
}

function addCsvControls(headers, columns) {
  columnControls = {};
  byId("column-fields").replaceChildren(...CSV_FIELDS.map(({ key, label }) => {
    const field = node("label", label);
    const select = node("select");
    select.append(new Option("선택 안 함", ""));
    headers.forEach((header, index) => select.append(new Option(header || "제목 없는 열 " + (index + 1), String(index))));
    select.value = columns[key] ?? "";
    columnControls[key] = select;
    field.append(select);
    return field;
  }));
}

function applyColumns() {
  if (!importedCsv) return;
  const columns = Object.fromEntries(Object.entries(columnControls)
    .filter(([, input]) => input.value !== "")
    .map(([key, input]) => [key, Number(input.value)]));
  const values = Object.values(columns);
  if (columns.studentName === undefined || columns.body === undefined || new Set(values).size !== values.length) {
    byId("column-map").open = true;
    setStatus("import-status", "학생 이름과 편지 내용에 해당하는 열을 선택해 주세요. 같은 열은 한 번만 연결할 수 있습니다.", true);
    return;
  }
  const records = lettersFromRows(importedCsv.rows, columns);
  csvVersions = new Map();
  for (const record of records) {
    const key = record.submissionId ?? record.key;
    const versions = csvVersions.get(key) ?? [];
    versions.push({ ...record, row: Number(record.key), key });
    csvVersions.set(key, versions);
  }
  const latest = [];
  for (const versions of csvVersions.values()) {
    versions.sort((a, b) => (b.revision ?? 0) - (a.revision ?? 0) ||
      (responseTime(b.timestamp) || 0) - (responseTime(a.timestamp) || 0) || b.row - a.row);
    latest.push({ ...versions[0], versionCount: versions.length });
  }
  loadLetters(latest, {
    kind: "csv",
    fileName: importedCsv.fileName,
    hasStudentIds: columns.studentId !== undefined,
  });
  const skipped = importedCsv.rows.length - records.length;
  const messages = [records.length ? "응답 " + records.length + "건 · 편지 " + latest.length + "건" : "출력할 응답이 0건입니다."];
  if (skipped) messages.push("이름이나 내용이 비어 있는 " + skipped + "건은 제외했습니다.");
  if (records.length && columns.relationship === undefined) messages.push("관계 열을 연결하면 제출한 보호자를 표시할 수 있습니다.");
  setStatus("import-status", messages.join(" "));
}

on("apply-columns", "click", applyColumns);
on("csv-file", "change", async (event) => {
  const input = event.currentTarget;
  const file = input.files[0];
  if (!file) return;
  input.value = "";
  const request = ++responseRead;
  try {
    const source = await fileText(file);
    if (request !== responseRead) return;
    importedCsv = { ...parseCsv(source), fileName: file.name };
    const columns = guessColumns(importedCsv.headers);
    addCsvControls(importedCsv.headers, columns);
    byId("column-map").hidden = false;
    byId("column-map").open = false;
    applyColumns();
  } catch (error) {
    if (request === responseRead) setStatus("import-status", error.message || "CSV를 열 수 없습니다.", true);
  }
});

on("sample-load", "click", () => {
  responseRead += 1;
  importedCsv = undefined;
  byId("column-map").hidden = true;
  loadLetters([
    { ...sample, key: "example-1", studentId: "30400" },
    {
      ...sample, key: "example-2", studentName: "민준", studentId: "30401", relationship: "아빠", sender: "사랑을 담아, 아빠가",
      body: "민준아, 졸업을 진심으로 축하해. 학교에서 있었던 일을 하나씩 이야기해 주던 시간이 오래 기억에 남을 것 같아.\n\n새로운 교실에서도 네가 궁금한 것들을 마음껏 찾아보렴. 네가 선택하는 길을 응원할게.",
      font: "noto-sans", paper: "ribbon",
    },
  ], { kind: "sample" });
  setStatus("import-status", "예시 편지 2건을 열었습니다.");
});
on("letter-search", "input", renderRows);
on("select-visible", "change", (event) => {
  visibleLetters().forEach((letter) => {
    if (event.currentTarget.checked) selectedKeys.add(letter.key);
    else selectedKeys.delete(letter.key);
  });
  renderRows();
});
on("reset-style", "click", () => {
  overrides.delete(currentKey);
  showTeacherPreview();
});

let printing = false;
async function printLetters(records) {
  if (printing || !records.length) return;
  printing = true;
  const auth = authGeneration;
  const printRoot = byId("print-root");
  setStatus("print-status", "인쇄할 편지를 준비하고 있습니다.");
  try {
    const useA4 = byId("print-paper").value === "a4";
    printRoot.classList.toggle("print-on-a4", useA4);
    const layouts = await Promise.all(records.map((record) => planLetter(styled(record), measureRoot)));
    if (auth !== authGeneration) return;
    const sheets = layouts.map(({ format, page }) => renderPrintPage(format, page));
    printRoot.replaceChildren(...sheets);
    await Promise.all([...printRoot.querySelectorAll("img")].map((image) => image.decode()));
    if (auth !== authGeneration) return;
    setStatus("print-status", layouts.every(({ fontLoaded }) => fontLoaded)
      ? ""
      : "일부 글꼴을 불러올 수 없어 같은 계열의 기본 글꼴을 적용했습니다.");
    window.print();
  } catch {
    printRoot.replaceChildren();
    setStatus("print-status", "인쇄 자료를 준비할 수 없습니다. 편지지가 화면에 표시되는지 확인한 뒤 다시 시도해 주세요.", true);
  } finally {
    printing = false;
  }
}
window.addEventListener("afterprint", () => byId("print-root").replaceChildren());
on("print-current", "click", () => printLetters([displayedLetter()].filter(Boolean)));
on("print-selected", "click", () => printLetters(letters.filter(({ key }) => selectedKeys.has(key))));
on("print-all", "click", () => printLetters(letters));

on("save-png", "click", async (event) => {
  const button = event.currentTarget;
  const record = displayedLetter();
  if (!record || button.disabled) return;
  const auth = authGeneration;
  button.disabled = true;
  setStatus("print-status", "편지 이미지를 준비하고 있습니다.");
  try {
    const plan = await planLetter(styled(record), measureRoot);
    const image = await letterPng(plan, measureRoot);
    if (auth === authGeneration) {
      downloadPng(image, record);
      setStatus("print-status", "현재 편지의 PNG 다운로드를 시작했습니다.");
    }
  } catch {
    if (auth === authGeneration) setStatus("print-status", "PNG 파일을 만들지 못했습니다. 다시 시도해 주세요.", true);
  } finally {
    button.disabled = false;
  }
});


async function teacherRequest(payload) {
  try {
    const options = payload ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }
      : { cache: "no-store" };
    const response = await fetch("/api/teacher", options);
    const result = await response.json().catch(() => null);
    return result?.ok && response.ok ? result : { code: result?.code ?? (response.status === 404 ? "api_missing" : "api_unavailable") };
  } catch {
    return { code: "api_unavailable" };
  }
}

const sameVersion = (a, b) => a.id ? a.id === b.id && a.revision === b.revision : a.row === b.row;

function versionDescription(version) {
  const origin = { submission: "최초 제출", parent: "학부모 수정", teacher: "교사 수정" }[version.actor] ?? "기존 응답";
  const student = [studentReference(version), version.studentName].filter(Boolean).join(" ");
  return [origin, student, writerLabel(version), version.googleStatus === "accepted" ? "Google 설문 확인" : ""].filter(Boolean).join(" · ");
}

on("letter-history-toggle", "click", async () => {
  const latest = currentLetter();
  if (!latest) return;
  const history = byId("letter-history");
  if (!history.hidden) {
    closeHistory();
    showTeacherPreview();
    return;
  }

  history.hidden = false;
  byId("letter-history-toggle").setAttribute("aria-expanded", "true");
  const sequence = ++historyGeneration;
  let versions = csvVersions.get(latest.key) ?? [];
  if (responseSource?.kind === "cloud") {
    setStatus("history-status", "버전 기록을 불러오고 있습니다…");
    const result = await teacherRequest({ action: "versions", id: latest.id });
    if (sequence !== historyGeneration) return;
    if (result.code === "login") {
      lockTeacher("교사 로그인이 만료되었습니다. 다시 로그인해 주세요.");
      return;
    }
    if (!result.ok) {
      setStatus("history-status", result.code === "missing"
        ? "이 편지 목록에 변경이 있었습니다. 받은 편지를 새로고침해 주세요."
        : "버전 기록을 불러오지 못했습니다.", true);
      return;
    }
    versions = result.versions.map(cloudLetter);
  }
  if (!versions.length || !sameVersion(versions[0], latest)) {
    setStatus("history-status", "더 최근의 변경이 있습니다. 받은 편지를 새로고침해 주세요.");
    return;
  }
  setStatus("history-status");
  const list = byId("letter-versions");
  list.replaceChildren(...versions.map((version, index) => {
    const item = node("li");
    const button = node("button", undefined, "version-button");
    button.type = "button";
    button.setAttribute("aria-pressed", String(index === 0));
    const time = node("strong", formatResponseTime(version.updatedAt ?? version.timestamp));
    if (index === 0) time.append(node("span", "최신본", "version-count"));
    button.append(time, node("span", versionDescription(version), "hint"));
    button.addEventListener("click", () => {
      viewedVersion = index === 0 ? undefined : version;
      for (const entry of list.querySelectorAll("button")) entry.setAttribute("aria-pressed", String(entry === button));
      setStatus("print-status");
      showTeacherPreview();
    });
    item.append(button);
    return item;
  }));
});

const editDialog = byId("letter-edit-dialog");
const deleteDialog = byId("letter-delete-dialog");
const editForm = byId("letter-edit-form");
const editSave = byId("letter-edit-save");
const deleteConfirm = byId("letter-delete-confirm");
const editInput = (name) => editForm.elements.namedItem(name);
const editPreview = new SheetPreview(byId("edit-preview-stage"));
const editShowOriginal = byId("edit-show-original");
let editTarget;
let deleteTarget;
let editPreviewSequence = 0;
let editPreviewTimer;

editInput("relationship").append(...RELATIONSHIPS.map((option) => new Option(option, option)));
editInput("font").append(...FONTS.map(({ key, title }) => new Option(title, key)));
editInput("paper").append(...PAPERS.map(({ key, title }) => new Option(title, key)));
for (const { key, label } of LETTER_SIZES) {
  const choice = node("label", undefined, "choice");
  const radio = node("input");
  radio.type = "radio";
  radio.name = "size";
  radio.value = key;
  radio.defaultChecked = key === "auto";
  choice.append(radio, node("span", label, "choice-card"));
  byId("edit-size-options").append(choice);
}

function syncEditOther() {
  const other = editInput("relationship").value === "기타";
  byId("edit-other-field").hidden = !other;
  editInput("otherRelationship").required = other;
  editInput("otherRelationship").disabled = !other;
}
editInput("relationship").addEventListener("change", syncEditOther);

async function showEditPreview(original = false) {
  const sequence = ++editPreviewSequence;
  const target = editTarget;
  if (!target || !editDialog.open || editSave.disabled) return;
  const draft = Object.fromEntries(new FormData(editForm));
  editShowOriginal.setAttribute("aria-pressed", String(original));
  byId("edit-preview-title").textContent = original ? "저장본 미리보기" : "수정본 미리보기";
  try {
    const plan = original ? await target.original
      : await planLetter({ ...draft, nameMatchesRoster: matchesRosterName(roster, draft) }, measureRoot);
    if (!plan || sequence !== editPreviewSequence || editTarget !== target || !editDialog.open) return;
    editPreview.update(plan);
    byId("edit-preview-caption").textContent = plan.format.layout.label + " · 1장 · 본문 " + bodySizeLabel(plan.format);
  } catch {
    if (sequence === editPreviewSequence) byId("edit-preview-caption").textContent = "미리보기를 불러오지 못했습니다.";
  }
}

editForm.addEventListener("input", () => {
  if (editSave.disabled) return;
  editPreviewSequence += 1;
  clearTimeout(editPreviewTimer);
  editPreviewTimer = setTimeout(() => showEditPreview(), 75);
});
editShowOriginal.addEventListener("click", () => {
  clearTimeout(editPreviewTimer);
  showEditPreview(editShowOriginal.getAttribute("aria-pressed") !== "true");
});

on("letter-edit-open", "click", () => {
  const record = currentLetter();
  if (responseSource?.kind !== "cloud" || !record || viewedVersion) return;
  const entries = savedFormConfig();
  const target = { record, entries };
  editTarget = target;
  const draft = styled(record);
  editForm.reset();
  for (const input of editForm.elements) {
    if (input.name && input.type !== "radio") input.value = draft[input.name] ?? "";
  }
  const originalSize = LETTER_SIZES.find(({ key }) => key === record.size) ?? LETTER_SIZES[0];
  editInput("size").value = originalSize.key;
  for (const name of ["classroom", "number"]) {
    const required = Boolean((entries ?? record.formEntries ?? DEFAULT_ENTRIES)[name]);
    byId("edit-" + name + "-field").hidden = !required && !record[name];
    editInput(name).required = required;
  }
  syncEditOther();
  setStatus("letter-edit-status");
  byId("edit-original-size").textContent = "저장된 비율 · " + originalSize.label;
  byId("edit-preview-caption").textContent = "";
  editShowOriginal.disabled = true;
  editDialog.showModal();
  target.original = planLetter({ ...record, nameMatchesRoster: matchesRosterName(roster, record) }, measureRoot)
    .then((plan) => {
      if (editTarget === target && editDialog.open) {
        byId("edit-original-size").textContent = "저장된 비율 · " +
          (originalSize.key === "auto" ? "자동 (" + plan.format.layout.label + ")" : originalSize.label);
        editShowOriginal.disabled = false;
      }
      return plan;
    }).catch(() => null);
  showEditPreview();
});

on("letter-delete-open", "click", () => {
  const record = currentLetter();
  if (responseSource?.kind !== "cloud" || !record || viewedVersion) return;
  deleteTarget = record;
  byId("letter-delete-summary").textContent = record.studentId + " " + record.studentName + " 학생 · " + writerLabel(record);
  setStatus("letter-delete-status");
  deleteDialog.showModal();
});

on("letter-edit-close", "click", () => { if (!editSave.disabled) editDialog.close(); });
on("letter-delete-cancel", "click", () => { if (!deleteConfirm.disabled) deleteDialog.close(); });
for (const [dialog, action] of [[editDialog, editSave], [deleteDialog, deleteConfirm]]) {
  dialog.addEventListener("cancel", (event) => { if (action.disabled) event.preventDefault(); });
}
editDialog.addEventListener("close", () => {
  clearTimeout(editPreviewTimer);
  editPreviewSequence += 1;
  editTarget = undefined;
  editPreview.pageFrame.replaceChildren();
  editForm.reset();
});
deleteDialog.addEventListener("close", () => {
  deleteTarget = undefined;
  byId("letter-delete-summary").textContent = "";
});

function reportActionError(result, target, fallback) {
  if (result.code === "login") {
    lockTeacher("교사 로그인이 만료되었습니다. 다시 로그인해 주세요.");
    return;
  }
  const messages = {
    conflict: "다른 기기에서 먼저 수정했습니다. 편지 목록을 새로고침해 주세요.",
    missing: "선택한 응답을 찾을 수 없습니다. 편지 목록을 새로고침해 주세요.",
    invalid: "학번, 이름, 관계, 편지 내용과 보내는 분을 확인해 주세요.",
  };
  setStatus(target, messages[result.code] ?? loginMessages[result.code] ?? fallback, true);
}

editForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (editSave.disabled || !editTarget) return;
  const { record, entries } = editTarget;
  const letter = Object.fromEntries(new FormData(editForm));
  const auth = authGeneration;
  const inputs = [...editForm.elements].filter((control) => control.name && !control.disabled);
  editSave.disabled = true;
  inputs.forEach((input) => { input.disabled = true; });
  setStatus("letter-edit-status", "수정본을 저장하고 Google 설문에 추가하고 있습니다…");
  const result = await teacherRequest({ action: "edit", id: record.id, revision: record.revision, letter, entries });
  editSave.disabled = false;
  inputs.forEach((input) => { input.disabled = false; });
  if (auth !== authGeneration) return;
  if (!result.ok) {
    reportActionError(result, "letter-edit-status", "수정본을 저장하지 못했습니다.");
    return;
  }

  editDialog.close();
  const next = cloudLetter(result.record);
  next.versionCount = (record.versionCount ?? 1) + 1;
  overrides.delete(record.key);
  const search = byId("letter-search");
  if (!matchesSearch(next, normalizeSearch(search.value))) search.value = "";
  loadLetters(letters.map((letter) => letter.id === record.id ? next : letter), responseSource, next.id);
  await refreshCloud(next.id);
  if (auth !== authGeneration) return;
  const confirmed = result.record.googleStatus === "accepted";
  setStatus("letter-action-status", confirmed
    ? "수정본을 저장하고 Google 설문에 새 응답을 추가했습니다."
    : "수정본을 웹앱에 저장했습니다. Google 설문 응답의 추가 여부를 확인하지 못했습니다.", !confirmed);
});

on("letter-delete-confirm", "click", async () => {
  if (deleteConfirm.disabled || !deleteTarget) return;
  const { id, revision } = deleteTarget;
  const auth = authGeneration;
  deleteConfirm.disabled = true;
  setStatus("letter-delete-status", "편지를 삭제하고 있습니다…");
  const result = await teacherRequest({ action: "delete", id, revision });
  deleteConfirm.disabled = false;
  if (auth !== authGeneration) return;
  if (!result.ok) {
    reportActionError(result, "letter-delete-status", "편지를 삭제하지 못했습니다.");
    return;
  }

  deleteDialog.close();
  loadLetters(letters.filter((letter) => letter.id !== id), responseSource);
  const refreshed = await refreshCloud();
  if (auth !== authGeneration) return;
  if (letters.length) setStatus("letter-action-status", "선택한 응답과 수정 이력을 삭제했습니다.");
  else if (refreshed) setStatus("cloud-status", "편지를 삭제했습니다. 접수된 편지 0건");
});

function lockTeacher(message = "") {
  authGeneration += 1;
  cloudGeneration += 1;
  responseRead += 1;
  rosterRead += 1;
  roster = [];
  rosterRevision = 0;
  importedCsv = undefined;
  if (rosterDialog.open) rosterDialog.close();
  if (settingsDialog.open) settingsDialog.close();
  if (editDialog.open) editDialog.close();
  if (deleteDialog.open) deleteDialog.close();
  byId("roster-input").value = "";
  byId("column-map").hidden = true;
  byId("column-fields").replaceChildren();
  byId("print-root").replaceChildren();
  byId("teacher-preview-stage").querySelector(".preview-page-frame")?.replaceChildren();
  loadLetters([], undefined);
  byId("teacher-password").value = "";
  byId("teacher-login").hidden = false;
  byId("teacher-dashboard-content").hidden = true;
  byId("cloud-refresh").disabled = false;
  setStatus("teacher-login-status", message, Boolean(message));
}

function earlierRoster() {
  try {
    return parseRoster(localStorage.getItem(rosterKey) || "");
  } catch {
    return [];
  }
}

async function refreshCloud(focusId) {
  const generation = ++cloudGeneration;
  const auth = authGeneration;
  const button = byId("cloud-refresh");
  button.disabled = true;
  setStatus("cloud-status", "저장된 편지를 불러오고 있습니다…");
  let data = await teacherRequest();
  if (cloudGeneration !== generation || auth !== authGeneration) return;

  if (data.ok && data.roster.revision === 0) {
    const students = earlierRoster();
    if (students.length) {
      const migrated = await teacherRequest({ action: "roster", students, revision: 0 });
      if (migrated.ok) data.roster = migrated.roster;
      else if (migrated.code === "conflict") data = await teacherRequest();
    }
  }

  if (cloudGeneration !== generation || auth !== authGeneration) return;
  button.disabled = false;
  if (!data.ok) {
    if (data.code === "login") {
      lockTeacher();
    } else if (byId("teacher-dashboard-content").hidden) {
      lockTeacher(loginMessages[data.code] ?? loginMessages.setup);
    } else {
      setStatus("cloud-status", loginMessages[data.code] ?? "받은 편지를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", true);
    }
    return;
  }

  responseRead += 1;
  importedCsv = undefined;
  byId("column-map").hidden = true;
  setStatus("import-status");
  if (data.roster.revision >= rosterRevision) {
    roster = data.roster.students;
    rosterRevision = data.roster.revision;
  }
  byId("teacher-login").hidden = true;
  byId("teacher-dashboard-content").hidden = false;
  loadLetters(data.letters.map(cloudLetter), { kind: "cloud" }, focusId);
  const unconfirmed = data.letters.filter(({ googleStatus }) => googleStatus !== "accepted").length;
  setStatus("cloud-status", "접수된 편지 " + data.letters.length + "건" +
    (unconfirmed ? " · Google 설문 사본 미확인 " + unconfirmed + "건" : ""));
  return true;
}

const loginMessages = {
  password: "비밀번호를 확인해 주세요.",
  locked: "로그인 시도가 많습니다. 잠시 뒤에 다시 시도해 주세요.",
  auth_hash: "Vercel Production의 TEACHER_PASSWORD_HASH에 v1.부터 시작하는 값을 저장하고 다시 배포해 주세요.",
  auth_session: "Vercel Production의 SESSION_SECRET에 스크립트가 생성한 값을 저장하고 다시 배포해 주세요.",
  redis_config: "Vercel Storage에서 Upstash를 같은 프로젝트의 Production에 연결하고 다시 배포해 주세요.",
  redis_url: "Upstash의 HTTPS REST URL을 확인해 주세요.",
  redis_access: "Upstash의 REST URL과 읽기·쓰기 토큰이 같은 데이터베이스의 값인지 확인해 주세요.",
  redis_unavailable: "저장소에 연결할 수 없습니다. Upstash 연결 상태를 확인해 주세요.",
  redis_command: "Upstash에 보낸 로그인 요청이 거부됐습니다. Vercel Logs의 /api/teacher를 확인해 주세요.",
  api_missing: "로그인 API가 보이지 않습니다. api 폴더를 포함한 전체 프로젝트를 배포해 주세요.",
  api_unavailable: "로그인 API에 연결하지 못했습니다. 최신 배포 상태를 확인해 주세요.",
  setup: "로그인 서버에서 오류가 발생했습니다. Vercel Logs의 /api/teacher를 확인해 주세요.",
};
on("teacher-login-form", "submit", async (event) => {
  event.preventDefault();
  const button = byId("teacher-login-button");
  const input = byId("teacher-password");
  if (button.disabled || !input.value) return;
  button.disabled = true;
  const password = input.value;
  input.value = "";
  setStatus("teacher-login-status", "로그인하고 있습니다…");
  const result = await teacherRequest({ action: "login", password });
  button.disabled = false;
  if (!result.ok) {
    setStatus("teacher-login-status", loginMessages[result.code] ?? loginMessages.setup, true);
    input.focus();
    return;
  }
  setStatus("teacher-login-status");
  await refreshCloud();
});
on("teacher-logout", "click", async () => {
  const result = await teacherRequest({ action: "logout" });
  if (result.ok) lockTeacher();
  else setStatus("cloud-status", "로그아웃을 확인할 수 없습니다. 다시 시도해 주세요.", true);
});
on("cloud-refresh", "click", () => refreshCloud());

export function startTeacherMode(onFormConfigChange) {
  onConfigChange = onFormConfigChange;
  return refreshCloud;
}
