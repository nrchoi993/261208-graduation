import { FONTS, PAPERS, DEFAULT_FONT, DEFAULT_PAPER, normalizeConfig } from "./model.mjs";
import { paperArt } from "./assets.mjs";

export const byId = (id) => document.getElementById(id);
export const on = (id, event, listener) => byId(id).addEventListener(event, listener);
export const node = (tag, value, className) => {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  if (className) element.className = className;
  return element;
};
export const setStatus = (id, message = "", error = false) => {
  byId(id).textContent = message;
  byId(id).dataset.error = error;
};

export const sample = {
  studentName: "하늘",
  relationship: "엄마",
  sender: "언제나 네 편인 가족이",
  body: "중학교 졸업을 축하해! 낯선 교실에 들어서던 네가 어느새 자기만의 걸음으로 여기까지 왔구나. 지치던 날에도 작은 일부터 다시 시작하는 네 모습이 참 대견했어.\n\n앞으로 만날 날들에도 네 속도로 걸어가렴. 언제나 네 편에서 응원할게.",
  font: DEFAULT_FONT,
  paper: DEFAULT_PAPER,
};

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

export function createStyles(container, prefix, onChange) {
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

export async function copyText(value, target = document.body) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const input = node("textarea");
    input.value = value;
    input.style.cssText = "position:fixed;left:-9999px;top:0;";
    target.append(input);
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

const formSettingsKey = "graduation-letter-form-v2";
let storedEntries;

export function savedFormConfig() {
  if (storedEntries !== undefined) return storedEntries;
  try {
    storedEntries = normalizeConfig(JSON.parse(localStorage.getItem(formSettingsKey)));
  } catch {
    storedEntries = null;
  }
  return storedEntries;
}

export function saveFormConfig(entries) {
  storedEntries = entries;
  try {
    if (entries) localStorage.setItem(formSettingsKey, JSON.stringify(entries));
    else localStorage.removeItem(formSettingsKey);
    return true;
  } catch {
    return false;
  }
}

export function showLayoutSize(id, layout) {
  const badge = byId(id);
  badge.textContent = layout.label;
  badge.title = layout.width + " × " + layout.height + " mm";
  badge.hidden = false;
}
