import {
  FORM_ROOT, FORM_URL, FONTS, PAPERS, FIELD_DEFS, DEFAULT_FONT, DEFAULT_PAPER, DEFAULT_ENTRIES, RELATIONSHIPS,
  normalizeConfig, readPrefill, encodeConfig, decodeConfig, formPayload, googleSubmission,
  parseCsv, guessColumns, lettersFromRows,
} from "./model.mjs";
import { paperArt } from "./assets.mjs";
import { planLetter, renderSheet, SheetPreview } from "./printing.mjs";
import { parseRoster, formatRoster, guardianLabel, matchRoster } from "./roster.mjs";

const byId = (id) => document.getElementById(id);
const on = (id, event, listener) => byId(id).addEventListener(event, listener);
const node = (tag, value, className) => {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  if (className) element.className = className;
  return element;
};
const setStatus = (id, message = "", error = false) => {
  byId(id).textContent = message;
  byId(id).dataset.error = error;
};

const settingsKey = "graduation-letter-form-v2";
const requestedMode = new URLSearchParams(location.search).get("mode");
const sharedConfig = decodeConfig(location.hash);
const parentOnly = requestedMode === "parent" || Boolean(sharedConfig);
let localConfig;
try {
  localConfig = normalizeConfig(JSON.parse(localStorage.getItem(settingsKey)));
} catch {
  localConfig = null;
}
const activeConfig = () => sharedConfig ?? (parentOnly ? DEFAULT_ENTRIES : localConfig ?? DEFAULT_ENTRIES);
const parentForm = byId("letter-form");
const relationInput = parentForm.elements.namedItem("relationship");
relationInput.append(...RELATIONSHIPS.map((relation) => new Option(relation, relation)));
const parentPreview = new SheetPreview(byId("parent-preview-stage"));
const teacherPreview = new SheetPreview(byId("teacher-preview-stage"));
const measureRoot = byId("measure-root");
const parentStyle = { font: DEFAULT_FONT, paper: DEFAULT_PAPER };
const sample = {
  studentName: "하늘",
  relationship: "엄마",
  sender: "언제나 네 편인 가족이",
  body: "중학교 졸업을 축하해! 낯선 교실에 들어서던 네가 어느새 자기만의 걸음으로 여기까지 왔구나. 지치던 날에도 작은 일부터 다시 시작하는 네 모습이 참 대견했어.\n\n앞으로 만날 날들에도 네 속도로 걸어가렴. 언제나 네 편에서 응원할게.",
  font: DEFAULT_FONT,
  paper: DEFAULT_PAPER,
};

function showView(teacher) {
  byId("teacher-view").hidden = !teacher;
  byId("parent-view").hidden = teacher;
  byId("teacher-toggle").textContent = teacher ? "편지 쓰기" : "교사 모드";
  window.scrollTo(0, 0);
}
byId("teacher-toggle").hidden = parentOnly;
on("teacher-toggle", "click", () => showView(byId("teacher-view").hidden));
on("home", "click", () => showView(false));
for (const link of document.querySelectorAll('a[href="#write"], a[href="#parent-preview"]')) {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    byId(link.hash.slice(1)).scrollIntoView({ block: "start" });
  });
}

function makeChoice(type, option, prefix, isPaper) {
  const label = node("label", undefined, "choice");
  const input = node("input");
  input.type = "radio";
  input.name = prefix + "-" + type;
  input.value = option.key;
  const card = node("span", undefined, isPaper ? "choice-card paper-card" : "choice-card");
  if (isPaper) {
    const image = node("img");
    image.alt = "";
    image.src = paperArt(option.key, true);
    card.append(image);
  } else {
    card.style.fontFamily = '"' + option.family + '", var(--' + option.group + ")";
  }
  card.append(node("span", option.title, "choice-label"));
  label.append(input, card);
  return label;
}

function createStyles(container, prefix, onChange) {
  const fonts = node("fieldset");
  fonts.append(node("legend", "글꼴"));
  for (const [group, title] of [["sans", "고딕 · Sans Serif"], ["serif", "명조 · Serif"]]) {
    const section = node("div", undefined, "font-group");
    section.append(node("span", title, "group-label"));
    const options = node("div", undefined, "option-grid");
    FONTS.filter((font) => font.group === group).forEach((font) => options.append(makeChoice("font", font, prefix, false)));
    section.append(options);
    fonts.append(section);
  }

  const papers = node("fieldset");
  papers.append(node("legend", "편지지"));
  const paperOptions = node("div", undefined, "paper-options");
  PAPERS.forEach((paper) => paperOptions.append(makeChoice("paper", paper, prefix, true)));
  papers.append(paperOptions);
  container.replaceChildren(fonts, papers);

  const radios = [...container.querySelectorAll("input")];
  radios.forEach((radio) => radio.addEventListener("change", () => {
    onChange(radio.name.endsWith("-paper") ? "paper" : "font", radio.value);
  }));
  return {
    update({ font, paper }) {
      radios.forEach((radio) => {
        radio.checked = radio.value === (radio.name.endsWith("-paper") ? paper : font);
      });
    },
  };
}

function readLetter() {
  const letter = { ...parentStyle };
  for (const key of ["studentId", "classroom", "number", "studentName", "relationship", "sender"]) {
    letter[key] = parentForm.elements.namedItem(key).value.trim();
  }
  letter.body = parentForm.elements.namedItem("body").value;
  return letter;
}

let parentStamp = 0;
let previewTimer;
async function showParentPreview(resetPage = false) {
  const sequence = ++parentStamp;
  const letter = readLetter();
  const demo = !letter.studentName && !letter.body && !letter.sender;
  const layout = await planLetter(demo ? { ...sample, ...parentStyle } : letter, measureRoot);
  if (sequence !== parentStamp) return;
  parentPreview.update(layout, resetPage);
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
  byId("form-fallback").hidden = true;
}

const parentOptions = createStyles(byId("parent-styles"), "parent", (type, value) => {
  parentStyle[type] = value;
  setStatus("form-status");
  byId("form-fallback").hidden = true;
  showParentPreview();
});
parentOptions.update(parentStyle);

relationInput.addEventListener("change", () => {
  const other = relationInput.value === "기타";
  byId("submit-letter").textContent = other ? "Google 설문에서 제출" : "편지 제출하기";
  byId("other-relationship-hint").hidden = !other;
});

parentForm.addEventListener("input", () => {
  const body = parentForm.elements.namedItem("body");
  byId("char-count").textContent = body.value.length.toLocaleString("ko-KR") + " / 4,000자";
  setStatus("form-status");
  byId("form-fallback").hidden = true;
  parentStamp += 1;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => showParentPreview(), 100);
});

async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const input = node("textarea");
    input.value = value;
    input.style.cssText = "position:fixed;left:-9999px;top:0;";
    (byId("settings").open ? byId("settings") : document.body).append(input);
    input.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      input.remove();
    }
  }
}

on("copy-letter", "click", async () => {
  const letter = readLetter();
  if (!letter.body.trim()) {
    setStatus("form-status", "복사할 편지 내용을 먼저 적어 주세요.", true);
    return;
  }
  const entries = activeConfig();
  const value = formPayload(letter, entries).get(entries.body);
  setStatus("form-status", await copyText(value)
    ? "편지 내용을 복사했습니다."
    : "편지 내용 입력란의 글을 직접 선택해 복사해 주세요.");
});

function submitToGoogle(payload) {
  const form = node("form");
  form.method = "POST";
  form.action = FORM_ROOT + "/formResponse";
  form.target = "_blank";
  form.rel = "noopener noreferrer";
  form.hidden = true;
  for (const [name, value] of [...payload, ["fvv", "1"], ["pageHistory", "0"]]) {
    const input = node("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.append(input);
  }
  document.body.append(form);
  form.submit();
  form.remove();
}

parentForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const entries = activeConfig();
  const letter = readLetter();
  const missing = [...parentForm.querySelectorAll("[required]")].find((input) => !letter[input.name]?.trim());
  if (missing) {
    setStatus("form-status", "필수 항목을 빠짐없이 작성해 주세요.", true);
    missing.focus();
    return;
  }
  const { payload, prefillUrl, canPrefillBody, reviewInGoogle } = googleSubmission(letter, entries);
  const fallback = byId("form-fallback");
  fallback.href = prefillUrl;
  fallback.textContent = reviewInGoogle ? "Google 설문 다시 열기" : "응답이 기록되지 않은 경우 Google 설문 열기";
  fallback.hidden = false;
  if (reviewInGoogle) {
    window.open(prefillUrl, "_blank", "noopener,noreferrer");
    setStatus("form-status", canPrefillBody
      ? "새 탭의 Google 설문에서 관계를 확인하고 제출해 주세요."
      : "본문이 길어 다른 항목만 미리 채웠습니다. ‘편지 내용 복사’를 눌러 설문에 붙여 넣고 관계를 확인한 뒤 제출해 주세요.");
    return;
  }
  submitToGoogle(payload);
  setStatus("form-status", "새 탭에서 Google 설문의 ‘응답이 기록되었습니다’ 메시지를 확인해 주세요." +
    (canPrefillBody ? "" : " 원본 설문으로 다시 작성할 경우 ‘편지 내용 복사’를 이용해 주세요."));
});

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
  for (const [key, input] of Object.entries(entryInputs)) input.value = activeConfig()[key] ?? "";
  byId("clear-config").disabled = !localConfig;
  const share = byId("share-settings");
  const hosted = /^https?:$/u.test(location.protocol);
  share.hidden = !hosted;
  if (hosted) {
    const link = new URL(location.href);
    link.search = "";
    link.searchParams.set("mode", "parent");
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
  localConfig = entries;
  let stored = true;
  try {
    localStorage.setItem(settingsKey, JSON.stringify(entries));
  } catch {
    stored = false;
  }
  refreshSettings();
  refreshParentConfig();
  const message = location.protocol === "file:"
    ? "이 화면에서 설문을 연결했습니다. 학부모용 링크는 배포 주소에서 연결 후 복사할 수 있습니다."
    : stored ? "연결을 저장했습니다. 위에서 학부모용 링크를 복사하세요." : "현재 탭에서 연결했습니다. 위에서 학부모용 링크를 복사하세요.";
  setStatus("settings-status", message);
});
on("clear-config", "click", () => {
  localConfig = null;
  try {
    localStorage.removeItem(settingsKey);
  } catch {
    // Some browsers disable local storage for private or local pages.
  }
  refreshSettings();
  refreshParentConfig();
  setStatus("settings-status", "보내 주신 설문의 기본 연결로 돌아갔습니다.");
});
on("copy-parent-url", "click", async () => {
  const input = byId("parent-url");
  const copied = await copyText(input.value);
  if (!copied) input.select();
  setStatus("settings-status", copied ? "학부모용 작성 링크를 복사했습니다." : "선택된 링크를 직접 복사해 주세요.");
});

const rosterKey = "graduation-letter-roster-v1";
const rosterDialog = byId("roster-dialog");
const rosterStates = { submitted: "제출", missing: "미제출", review: "확인 필요", unchecked: "응답 미확인" };
let roster = [];
try {
  roster = parseRoster(localStorage.getItem(rosterKey) || "");
} catch {
  // A private browser session or invalid saved text can start with an empty roster.
}
let importedCsv;
let responseSource;
let responseRead = 0;
let rosterRead = 0;
let rosterReport;
let letters = [];
let currentKey;
let teacherStamp = 0;
let columnControls = {};
const selectedKeys = new Set();
const overrides = new Map();
const styleOptions = createStyles(byId("teacher-style-options"), "teacher", (type, value) => {
  overrides.set(currentKey, { ...overrides.get(currentKey), [type]: value });
  showTeacherPreview();
});
const currentLetter = () => letters.find((letter) => letter.key === currentKey);
const styled = (letter) => ({ ...letter, ...overrides.get(letter.key) });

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
        currentKey = student.letters[0].key;
        renderRows();
        showTeacherPreview(true);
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
    const guardianCounts = new Map();
    for (const letter of student.letters) {
      const label = guardianLabel(letter);
      guardianCounts.set(label, (guardianCounts.get(label) ?? 0) + 1);
    }
    const guardians = [...guardianCounts].map(([label, count]) => count > 1 ? label + " (" + count + "건)" : label);
    row.append(node("td", student.studentId), nameCell, stateCell, node("td", guardians.join(" / ") || "—"));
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
  const ready = responseSource?.kind === "csv" && responseSource.hasStudentIds;
  rosterReport = matchRoster(roster, ready ? letters : [], ready);
  byId("roster-overview").hidden = !roster.length;
  byId("roster-summary").textContent = roster.length
    ? roster.length + "명 등록 · 이 브라우저에서 확인 가능"
    : "학번과 이름을 먼저 등록해 주세요.";
  if (!roster.length) return;
  byId("roster-data-status").textContent = ready
    ? "불러온 응답 CSV 기준 · " + responseSource.fileName
    : responseSource?.kind === "csv" ? "응답 CSV의 학번 열을 연결하면 제출 현황을 확인할 수 있습니다."
      : "응답 CSV를 불러오면 제출 여부를 확인할 수 있습니다.";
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
on("roster-save", "click", () => {
  try {
    roster = parseRoster(byId("roster-input").value);
  } catch (error) {
    setStatus("roster-form-status", error.message, true);
    return;
  }
  byId("roster-filter").value = "all";
  refreshRoster();
  renderRows();
  try {
    localStorage.setItem(rosterKey, formatRoster(roster));
    rosterDialog.close();
  } catch {
    byId("roster-summary").textContent = roster.length + "명 등록 · 현재 탭에서만 사용 가능";
    setStatus("roster-form-status", "브라우저가 명렬 저장을 제한했습니다. 현재 탭이 열려 있는 동안에는 사용할 수 있습니다.", true);
  }
});

function studentReference(letter) {
  return [letter.studentId, letter.classroom && letter.classroom + (/반$/u.test(letter.classroom) ? "" : "반"),
    letter.number && letter.number + (/번$/u.test(letter.number) ? "" : "번")].filter(Boolean).join(" ");
}

function visibleLetters() {
  const normalizeSearch = (value) => value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
  const term = normalizeSearch(byId("letter-search").value);
  return letters.filter((letter) =>
    normalizeSearch(studentReference(letter) + letter.studentName + guardianLabel(letter)).includes(term)
  );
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
    checkbox.setAttribute("aria-label", letter.studentName + " 학생 · " + guardianLabel(letter) + " 편지 선택");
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
    button.append(node("span", guardianLabel(letter)));
    if (roster.length && rosterReport.unmatchedKeys.has(letter.key)) {
      button.append(node("span", "명렬 확인", "unmatched-mark"));
    }
    button.addEventListener("click", () => {
      currentKey = letter.key;
      setStatus("print-status");
      refreshCurrentRow();
      showTeacherPreview(true);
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

async function showTeacherPreview(resetPage = false) {
  const selected = currentLetter();
  if (!selected) return;
  const stamp = ++teacherStamp;
  const letter = styled(selected);
  styleOptions.update(letter);
  byId("reset-style").disabled = !overrides.has(currentKey);
  const layout = await planLetter(letter, measureRoot);
  if (stamp !== teacherStamp) return;
  teacherPreview.update(layout, resetPage);
  byId("teacher-preview-caption").textContent = letter.studentName + " · " + guardianLabel(letter) + " · " +
    layout.pages.length + "장 · 본문 " + layout.format.bodyPt + "pt";
  byId("teacher-preview-tip").textContent = layout.fontLoaded
    ? "인쇄 대화상자에서 A4를 선택하세요. PDF로 저장할 수도 있습니다."
    : "선택한 글꼴을 불러올 수 없어 기본 글꼴로 표시합니다.";
}

function loadLetters(records, source) {
  teacherStamp += 1;
  letters = records;
  responseSource = source;
  currentKey = letters[0]?.key;
  overrides.clear();
  selectedKeys.clear();
  byId("letter-search").value = "";
  byId("teacher-workspace").hidden = letters.length === 0;
  byId("roster-filter").value = "all";
  setStatus("print-status");
  refreshRoster();
  renderRows();
  showTeacherPreview(true);
}

function addCsvControls(headers, columns) {
  columnControls = {};
  byId("column-fields").replaceChildren(...FIELD_DEFS.map(({ key, label }) => {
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
  loadLetters(records, {
    kind: "csv",
    fileName: importedCsv.fileName,
    hasStudentIds: columns.studentId !== undefined,
  });
  const skipped = importedCsv.rows.length - records.length;
  const messages = [records.length ? records.length + "건을 가져왔습니다." : "출력할 응답이 0건입니다."];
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
    { ...sample, key: "example-1", studentId: "30401" },
    {
      ...sample, key: "example-2", studentName: "민준", studentId: "30402", relationship: "아빠", sender: "사랑을 담아, 아빠가",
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
  showTeacherPreview(true);
});

let printing = false;
async function printLetters(records) {
  if (printing || !records.length) return;
  printing = true;
  const printRoot = byId("print-root");
  setStatus("print-status", "인쇄할 편지를 준비하고 있습니다.");
  try {
    const layouts = await Promise.all(records.map((record) => planLetter(styled(record), measureRoot)));
    const sheets = layouts.flatMap(({ format, pages }) => pages.map((page) => renderSheet(format, page)));
    printRoot.replaceChildren(...sheets);
    await Promise.all([...printRoot.querySelectorAll("img")].map((image) => image.decode()));
    setStatus("print-status", layouts.every(({ fontLoaded }) => fontLoaded)
      ? ""
      : "일부 글꼴을 불러올 수 없어 같은 계열의 기본 글꼴을 적용했습니다.");
    window.print();
  } catch {
    setStatus("print-status", "인쇄 자료를 준비할 수 없습니다. 편지지가 화면에 표시되는지 확인한 뒤 다시 시도해 주세요.", true);
  } finally {
    printing = false;
  }
}
window.addEventListener("afterprint", () => byId("print-root").replaceChildren());
on("print-current", "click", () => printLetters([currentLetter()].filter(Boolean)));
on("print-selected", "click", () => printLetters(letters.filter(({ key }) => selectedKeys.has(key))));
on("print-all", "click", () => printLetters(letters));

refreshParentConfig();
refreshRoster();
if (!parentOnly && requestedMode === "teacher") showView(true);
showParentPreview(true);
