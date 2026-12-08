import { DEFAULT_FONT, DEFAULT_PAPER, FONTS, PAPERS, letterHeading } from "./model.mjs";
import { LETTER_LAYOUTS, chooseLetterFormat, compactLetterFormat, textInsets, artworkFor } from "./letter-layout.mjs";

const MAX_BODY_PT = 16;
const MIN_BODY_PT = 6.5;
const A4 = LETTER_LAYOUTS.at(-1);
const FIT_PADDING = 3;

const make = (tag, className, value) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
};

const fallbackFont = (font) => font.group === "sans"
  ? '"Noto Sans KR", "Malgun Gothic", sans-serif'
  : '"Noto Serif KR", Batang, serif';

function formatSpec(letter) {
  const font = FONTS.find(({ key }) => key === letter.font) ?? FONTS.find(({ key }) => key === DEFAULT_FONT);
  const paper = PAPERS.find(({ key }) => key === letter.paper) ?? PAPERS.find(({ key }) => key === DEFAULT_PAPER);
  return { font, paper };
}

async function loadFont(font, text) {
  if (!document.fonts) return false;
  const glyphs = [...new Set([...text])].join("") || "졸업을 축하해";
  const loads = [
    document.fonts.load('400 18px "' + font.family + '"', glyphs),
    document.fonts.load('700 18px "' + font.family + '"', glyphs),
    document.fonts.load('400 18px ' + fallbackFont(font).split(",")[0], glyphs),
  ];
  const [regular, bold] = await Promise.allSettled(loads);
  return regular.status === "fulfilled" && regular.value.length > 0 && bold.status === "fulfilled";
}

function applySheetSize(sheet, paper, layout, bodyPt) {
  const { top, bottom } = textInsets(paper, layout);
  const dimensions = {
    width: layout.width, height: layout.height, margin: layout.margin,
    gap: layout.gap, top, bottom,
  };
  for (const [name, value] of Object.entries(dimensions)) sheet.style.setProperty("--letter-" + name, value + "mm");
  sheet.style.setProperty("--letter-side", layout.side ?? "12%");
  sheet.style.setProperty("--letter-line-height", layout.lineHeight ?? 1.88);
  sheet.style.setProperty("--letter-body-size", bodyPt + "pt");
  sheet.style.setProperty("--letter-address-size", Math.min(18, bodyPt + 2) + "pt");
}

function makeSheet({ font, paper, layout, bodyPt, artUrl }) {
  const sheet = make("article", "letter-sheet");
  sheet.style.setProperty("--letter-font", '"' + font.family + '", ' + fallbackFont(font));
  applySheetSize(sheet, paper, layout, bodyPt);

  if (artUrl) {
    const image = make("img", "letter-art");
    image.alt = "";
    image.src = artUrl;
    sheet.append(image);
  }

  const text = make("div", "letter-text");
  const flow = make("div", "letter-flow");
  const header = make("div", "letter-to");
  const body = make("div", "letter-body");
  const signature = make("div", "letter-from");
  flow.append(header, body, signature);
  text.append(flow);
  sheet.append(text);
  return { sheet, text, flow, header, body, signature };
}

function fillSheet(nodes, page) {
  nodes.header.textContent = page.to;
  nodes.header.hidden = !page.to;
  nodes.body.textContent = page.body.endsWith("\n") ? page.body + "\u200B" : page.body;
  nodes.body.hidden = !page.body;
  nodes.signature.textContent = page.from;
  nodes.signature.hidden = !page.from;
}

function chooseBodySize(fitsAtSize, minimum) {
  let best;
  let low = minimum * 4;
  let high = MAX_BODY_PT * 4;
  while (low <= high) {
    const step = Math.floor((low + high) / 2);
    if (fitsAtSize(step / 4)) {
      best = step / 4;
      low = step + 1;
    } else {
      high = step - 1;
    }
  }
  return best;
}

function compactEmptyLines(text) {
  return text.replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/gu, "").replace(/\n(?:[ \t]*\n)+/gu, "\n");
}

function fitFlowScale(measure) {
  const available = measure.text.clientHeight - FIT_PADDING;
  let best = Math.min(1, available / measure.flow.getBoundingClientRect().height);
  let high = 1;
  for (let attempt = 0; attempt < 14; attempt += 1) {
    const scale = (best + high) / 2;
    measure.flow.style.width = 100 / scale + "%";
    if (measure.flow.getBoundingClientRect().height * scale <= available) best = scale;
    else high = scale;
  }
  measure.flow.style.width = 100 / best + "%";
  return best;
}

export async function planLetter(letter, measureRoot) {
  const format = { ...formatSpec(letter), layout: A4, bodyPt: MAX_BODY_PT, scale: 1 };
  const page = { to: letterHeading(letter), from: letter.sender ?? "", body: (letter.body ?? "").replace(/\r\n?/gu, "\n") };
  const fontLoaded = await loadFont(format.font, page.to + page.body + page.from);
  const measure = makeSheet(format);
  measureRoot.append(measure.sheet);
  try {
    fillSheet(measure, page);
    const fits = () => measure.flow.getBoundingClientRect().height + FIT_PADDING <= measure.text.clientHeight;
    const fitsAtSize = (layout, size) => {
      applySheetSize(measure.sheet, format.paper, layout, size);
      return fits();
    };
    const normal = LETTER_LAYOUTS.find(({ key }) => key === letter.size) ?? chooseLetterFormat(fitsAtSize);
    const layouts = [normal, compactLetterFormat(normal), compactLetterFormat(normal, true)];
    for (let index = 0; index < layouts.length; index += 1) {
      format.layout = layouts[index];
      format.bodyPt = chooseBodySize((size) => fitsAtSize(format.layout, size), [11.5, 9.5, MIN_BODY_PT][index]);
      if (format.bodyPt) break;
    }
    if (!format.bodyPt) {
      const compactBody = compactEmptyLines(page.body);
      if (compactBody !== page.body) {
        page.body = compactBody;
        fillSheet(measure, page);
        format.bodyPt = chooseBodySize((size) => fitsAtSize(format.layout, size), MIN_BODY_PT);
      }
    }
    format.bodyPt ??= MIN_BODY_PT;
    applySheetSize(measure.sheet, format.paper, format.layout, format.bodyPt);

    if (!fits()) {
      format.scale = fitFlowScale(measure);
    } else {
      const lineGap = format.bodyPt * (format.layout.lineHeight ?? 1.88) * 25.4 / 72;
      const spacious = { ...format.layout, gap: Math.max(format.layout.gap, lineGap) };
      if (fitsAtSize(spacious, format.bodyPt)) format.layout = spacious;
      else applySheetSize(measure.sheet, format.paper, format.layout, format.bodyPt);
    }

    const bounds = measure.text.getBoundingClientRect();
    const sheet = measure.sheet.getBoundingClientRect();
    const textHeight = measure.flow.getBoundingClientRect().height * format.scale;
    const centered = sheet.top + (sheet.height - textHeight) / 2 - bounds.top;
    page.offset = Math.max(0, Math.min(centered, bounds.height - textHeight - FIT_PADDING));
  } finally {
    measure.sheet.remove();
  }
  format.artUrl = await artworkFor(format.paper, format.layout);
  return { format, fontLoaded, page };
}

export function renderSheet(format, page) {
  const nodes = makeSheet(format);
  fillSheet(nodes, page);
  nodes.flow.style.marginTop = (page.offset ?? 0) + "px";
  if (format.scale < 1) {
    nodes.flow.style.width = 100 / format.scale + "%";
    nodes.flow.style.transform = "scale(" + format.scale + ")";
  }
  return nodes.sheet;
}

export function bodySizeLabel({ bodyPt, scale }) {
  return (Math.round(bodyPt * scale * 100) / 100).toLocaleString("ko-KR") + "pt";
}

export function renderPrintPage(format, page) {
  const wrapper = make("div", "letter-print-page");
  wrapper.dataset.layout = format.layout.key;
  wrapper.style.setProperty("--letter-height", format.layout.height + "mm");
  wrapper.append(renderSheet(format, page));
  return wrapper;
}

export class SheetPreview {
  constructor(stage) {
    this.stage = stage;
    this.viewport = make("div", "preview-viewport");
    this.pageFrame = make("div", "preview-page-frame");
    this.viewport.append(this.pageFrame);
    stage.replaceChildren(this.viewport);
    this.resize = new ResizeObserver(() => this.scalePage());
    this.resize.observe(this.pageFrame);
  }

  scalePage() {
    const sheet = this.pageFrame.firstElementChild;
    if (!sheet || !this.pageFrame.clientWidth) return;
    this.pageFrame.style.setProperty("--preview-scale", this.pageFrame.clientWidth / sheet.offsetWidth);
  }

  update({ format, page }) {
    const { width, height } = format.layout;
    this.pageFrame.style.aspectRatio = width + " / " + height;
    this.pageFrame.replaceChildren(renderSheet(format, page));
    this.scalePage();
  }
}
