import { renderSheet } from "./printing.mjs";

const PIXELS_PER_MM = 300 / 25.4;
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter("ko", { granularity: "grapheme" }) : null;

function drawArtwork(context, image, sheetBounds) {
  const { left, top, width, height } = image.getBoundingClientRect();
  const scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
  const drawWidth = image.naturalWidth * scale;
  const drawHeight = image.naturalHeight * scale;
  context.drawImage(image, left - sheetBounds.left + (width - drawWidth) / 2,
    top - sheetBounds.top + (height - drawHeight) / 2, drawWidth, drawHeight);
}

function drawText(context, element, sheetBounds, scale) {
  const source = element.firstChild;
  if (element.hidden || !source?.length) return;
  const style = getComputedStyle(element);
  const block = element.getBoundingClientRect();
  const lineHeight = parseFloat(style.lineHeight) * scale;
  // An inline marker gives the CSS baseline used by the preview, including fallback fonts.
  const marker = document.createElement("span");
  marker.style.cssText = "display:inline-block;width:0;height:0;vertical-align:baseline;";
  element.append(marker);
  const firstBaseline = marker.getBoundingClientRect().top -
    (Math.round(block.height / lineHeight) - 1) * lineHeight;
  marker.remove();

  const rows = new Map();
  const range = document.createRange();
  let offset = 0;
  for (const segment of segmenter?.segment(source.data) ?? source.data) {
    const character = typeof segment === "string" ? segment : segment.segment;
    const start = offset;
    offset += character.length;
    if (character === "\n") continue;
    range.setStart(source, start);
    range.setEnd(source, offset);
    const bounds = range.getBoundingClientRect();
    const row = Math.max(0, Math.floor((bounds.top + bounds.height / 2 - block.top) / lineHeight));
    const runs = rows.get(row) ?? [];
    let run = runs.at(-1);
    if (character === "\t" || !run) {
      run = { left: bounds.left, text: "" };
      runs.push(run);
      rows.set(row, runs);
    }
    if (character !== "\t") {
      if (!run.text || bounds.width > 0) run.left = run.text ? Math.min(run.left, bounds.left) : bounds.left;
      run.text += character;
    }
  }

  context.font = style.fontStyle + " " + style.fontWeight + " " +
    parseFloat(style.fontSize) * scale + "px " + style.fontFamily;
  context.direction = style.direction;
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.fillStyle = style.color;
  for (const [row, runs] of rows) {
    const baseline = firstBaseline + row * lineHeight - sheetBounds.top;
    for (const run of runs) {
      if (run.text.trim()) context.fillText(run.text, run.left - sheetBounds.left, baseline);
    }
  }
}

export async function letterPng({ format, page }, measureRoot) {
  const sheet = renderSheet(format, page);
  const image = sheet.querySelector(".letter-art");
  if (image) await image.decode();

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(format.layout.width * PIXELS_PER_MM);
  canvas.height = Math.round(format.layout.height * PIXELS_PER_MM);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not create image canvas");
  measureRoot.append(sheet);
  try {
    const bounds = sheet.getBoundingClientRect();
    context.scale(canvas.width / bounds.width, canvas.height / bounds.height);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, bounds.width, bounds.height);
    if (image) drawArtwork(context, image, bounds);
    for (const element of sheet.querySelector(".letter-flow").children) {
      drawText(context, element, bounds, format.scale);
    }
  } finally {
    sheet.remove();
  }
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not encode letter image")), "image/png");
  });
}

export function downloadPng(blob, { studentId, studentName }) {
  const subject = [studentId, studentName].filter(Boolean).join("-").replace(/[\\/:*?"<>|\p{C}]/gu, "_");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = (subject ? subject + "-" : "") + "졸업편지.png";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
