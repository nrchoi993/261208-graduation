import { DEFAULT_FONT, DEFAULT_PAPER, FONTS, PAPERS, letterHeading } from "./model.mjs";
import { DENSE_A4, LETTER_LAYOUTS, chooseLetterFormat, textInsets, artworkFor } from "./letter-layout.mjs";

const MAX_BODY_PT = 16;
const MIN_BODY_PT = 11.5;
const MIN_ONE_PAGE_PT = 9.5;
const A4 = LETTER_LAYOUTS.at(-1);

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

const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ko", { granularity: "grapheme" }) : null;

function boundaries(text) {
  if (segmenter) return [...Array.from(segmenter.segment(text), (part) => part.index), text.length];
  let offset = 0;
  return [0, ...Array.from(text, (character) => {
    offset += character.length;
    return offset;
  })];
}

export function partitionLetter({ to, body, from }, fits) {
  const offsets = boundaries(body);
  const count = offsets.length - 1;
  const pages = [];
  let start = 0;
  do {
    const heading = pages.length === 0 ? to : "";
    const lastPage = { to: heading, body: body.slice(offsets[start]), from };
    if (fits(lastPage) || count - start <= 1) {
      pages.push(lastPage);
      break;
    }

    let low = start + 1;
    let high = count - 1;
    let end = low;
    while (low <= high) {
      const middle = Math.floor((low + high) / 2);
      if (fits({ to: heading, body: body.slice(offsets[start], offsets[middle]), from: "" })) {
        end = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    // Use a nearby line or word boundary when one falls within the page.
    const windowStart = Math.max(start + 1, end - Math.min(42, Math.floor((end - start) / 9)));
    for (let index = end; index >= windowStart; index -= 1) {
      if (/\s/u.test(body.slice(offsets[index - 1], offsets[index]))) {
        end = index;
        break;
      }
    }
    pages.push({ to: heading, body: body.slice(offsets[start], offsets[end]), from: "" });
    start = end;
  } while (start < count);
  return pages;
}

export function chooseBodySize(fitsAtSize, minimum = MIN_BODY_PT) {
  for (let size = MAX_BODY_PT; size > minimum; size -= 0.5) {
    if (fitsAtSize(size)) return size;
  }
  return minimum;
}

export async function planLetter(letter, measureRoot) {
  const format = { ...formatSpec(letter), layout: A4, bodyPt: MAX_BODY_PT };
  const to = letterHeading(letter);
  const from = letter.sender;
  const fontLoaded = await loadFont(format.font, to + letter.body + from);
  const measure = makeSheet(format);
  measureRoot.replaceChildren(measure.sheet);

  const fits = (page) => {
    fillSheet(measure, page);
    return measure.flow.getBoundingClientRect().height + 2 <= measure.text.clientHeight;
  };
  let pages;
  try {
    const page = { to, from, body: letter.body };
    const fitsAtSize = (layout, size) => {
      applySheetSize(measure.sheet, format.paper, layout, size);
      return fits(page);
    };
    format.layout = chooseLetterFormat(fitsAtSize);
    let minimum = MIN_BODY_PT;
    if (!fitsAtSize(format.layout, minimum)) {
      format.layout = DENSE_A4;
      if (fitsAtSize(DENSE_A4, MIN_ONE_PAGE_PT)) minimum = MIN_ONE_PAGE_PT;
    }
    format.bodyPt = chooseBodySize((size) => fitsAtSize(format.layout, size), minimum);
    applySheetSize(measure.sheet, format.paper, format.layout, format.bodyPt);
    const bounds = measure.text.getBoundingClientRect();
    const sheet = measure.sheet.getBoundingClientRect();
    pages = partitionLetter(page, fits).map((part) => {
      fillSheet(measure, part);
      const textHeight = measure.flow.getBoundingClientRect().height;
      // Center the letter on the sheet, within the area clear of illustrations.
      const centered = sheet.top + (sheet.height - textHeight) / 2 - bounds.top;
      const offset = Math.max(0, Math.min(centered, bounds.height - textHeight - 1));
      return { ...part, offset };
    });
  } finally {
    measureRoot.replaceChildren();
  }
  format.artUrl = await artworkFor(format.paper, format.layout);
  return { format, fontLoaded, pages };
}

export function renderSheet(format, page) {
  const nodes = makeSheet(format);
  fillSheet(nodes, page);
  nodes.flow.style.marginTop = (page.offset ?? 0) + "px";
  return nodes.sheet;
}

export function renderPrintPage(format, page) {
  const wrapper = make("div", "letter-print-page");
  wrapper.dataset.layout = format.layout.key;
  wrapper.append(renderSheet(format, page));
  return wrapper;
}

export class SheetPreview {
  constructor(stage) {
    this.stage = stage;
    this.viewport = make("div", "preview-viewport");
    this.pageFrame = make("div", "preview-page-frame");
    this.controls = make("div", "preview-controls");
    this.previous = make("button", "button quiet", "이전");
    this.next = make("button", "button quiet", "다음");
    this.indicator = make("span", "hint");
    this.indicator.setAttribute("aria-live", "polite");
    this.previous.type = "button";
    this.next.type = "button";
    this.viewport.append(this.pageFrame);
    this.controls.append(this.previous, this.indicator, this.next);
    stage.replaceChildren(this.viewport, this.controls);
    this.controls.hidden = true;
    this.index = 0;
    this.resize = new ResizeObserver(() => this.scalePage());
    this.resize.observe(this.pageFrame);
    this.previous.addEventListener("click", () => this.go(-1));
    this.next.addEventListener("click", () => this.go(1));
  }

  scalePage() {
    const sheet = this.pageFrame.firstElementChild;
    if (!sheet || !this.pageFrame.clientWidth) return;
    this.pageFrame.style.setProperty("--preview-scale", this.pageFrame.clientWidth / sheet.offsetWidth);
  }

  update(layout, resetPage) {
    this.layout = layout;
    this.index = resetPage ? 0 : Math.min(this.index, layout.pages.length - 1);
    this.render();
  }

  go(delta) {
    this.index = Math.min(Math.max(this.index + delta, 0), this.layout.pages.length - 1);
    this.render();
  }

  render() {
    const { width, height } = this.layout.format.layout;
    this.pageFrame.style.aspectRatio = width + " / " + height;
    this.pageFrame.replaceChildren(renderSheet(this.layout.format, this.layout.pages[this.index]));
    this.scalePage();
    this.controls.hidden = this.layout.pages.length < 2;
    this.indicator.textContent = (this.index + 1) + " / " + this.layout.pages.length + "장";
    this.previous.disabled = this.index === 0;
    this.next.disabled = this.index === this.layout.pages.length - 1;
  }
}
