import { paperArt } from "./assets.mjs";

export const LETTER_LAYOUTS = [
  { key: "square", label: "1:1", width: 132, height: 132, margin: 4.5, ornamentScale: .70, gap: 4 },
  { key: "portrait", label: "3:4", width: 153, height: 204, margin: 5, ornamentScale: .85, gap: 5 },
  { key: "tall", label: "9:16", width: 144, height: 256, margin: 5, ornamentScale: 1, gap: 5 },
  { key: "a4", label: "A4", width: 210, height: 297, margin: 5.5, ornamentScale: 1, gap: 6 },
];

const A4 = LETTER_LAYOUTS.at(-1);
export const DENSE_A4 = { ...A4, key: "a4-dense", ornamentScale: .71, gap: 3.2, side: "9%", lineHeight: 1.48 };
const TOP_FRACTION = .19;
const MIN_COMPACT_BODY_PT = 15.5;
const SOURCE_WIDTH = 1055;
const SOURCE_HEIGHT = 1491;

export function chooseLetterFormat(fitsAtSize) {
  return LETTER_LAYOUTS.slice(0, -1).find((format) => fitsAtSize(format, MIN_COMPACT_BODY_PT)) ?? A4;
}

export function artworkGrid(paper, layout, sourceWidth = SOURCE_WIDTH, sourceHeight = SOURCE_HEIGHT) {
  const artWidthMm = layout.width - 2 * layout.margin;
  const artHeightMm = layout.height - 2 * layout.margin;
  const width = sourceWidth;
  const height = Math.round(width * artHeightMm / artWidthMm);
  const [top, right, bottom, left] = paper.artSlices;
  const sourceX = [0, Math.round(left * sourceWidth), Math.round((1 - right) * sourceWidth), sourceWidth];
  const sourceY = [0, Math.round(top * sourceHeight), Math.round((1 - bottom) * sourceHeight), sourceHeight];

  // Keep the illustrations in the corners proportional while the empty center changes size.
  // The sky motif spans the whole edge, so retain its original width across each strip.
  const scale = paper.key === "sky" ? 1 : layout.ornamentScale;
  const targetX = [0, Math.round(sourceX[1] * scale), width - Math.round((sourceWidth - sourceX[2]) * scale), width];
  const targetY = [0, Math.round(sourceY[1] * scale), height - Math.round((sourceHeight - sourceY[2]) * scale), height];
  return { sourceX, sourceY, targetX, targetY, width, height, artHeightMm };
}

function remapY(y, source, target) {
  for (let index = 0; index < source.length - 1; index += 1) {
    if (y <= source[index + 1]) {
      const offset = (y - source[index]) / (source[index + 1] - source[index]);
      return target[index] + offset * (target[index + 1] - target[index]);
    }
  }
  return target.at(-1);
}

export function textInsets(paper, layout) {
  if (layout.key === A4.key) return { top: A4.height * TOP_FRACTION, bottom: A4.height * paper.bottom / 100 };
  const grid = artworkGrid(paper, layout);
  const sourceHeightMm = A4.height - 2 * A4.margin;
  const mapPosition = (positionMm) => {
    const y = (positionMm - A4.margin) * SOURCE_HEIGHT / sourceHeightMm;
    return layout.margin + remapY(y, grid.sourceY, grid.targetY) / grid.height * grid.artHeightMm;
  };
  return {
    top: mapPosition(A4.height * TOP_FRACTION),
    bottom: layout.height - mapPosition(A4.height * (1 - paper.bottom / 100)),
  };
}

const arranged = new Map();

async function redrawPaper(paper, layout, original) {
  const image = new Image();
  image.src = original;
  await image.decode();
  const { sourceX, sourceY, targetX, targetY, width, height } = artworkGrid(
    paper, layout, image.naturalWidth, image.naturalHeight,
  );
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return original;

  for (let row = 0; row < 3; row += 1) {
    const sourceHeight = sourceY[row + 1] - sourceY[row];
    const targetHeight = targetY[row + 1] - targetY[row];
    for (let col = 0; col < 3; col += 1) {
      const sourceWidth = sourceX[col + 1] - sourceX[col];
      const targetWidth = targetX[col + 1] - targetX[col];
      if (!sourceWidth || !sourceHeight || !targetWidth || !targetHeight) continue;
      context.drawImage(image,
        sourceX[col], sourceY[row], sourceWidth, sourceHeight,
        targetX[col], targetY[row], targetWidth, targetHeight,
      );
    }
  }
  return canvas.toDataURL("image/webp", .95);
}

export async function artworkFor(paper, layout) {
  const original = paperArt(paper.key);
  if (layout.key === A4.key) return original;
  const key = paper.key + "/" + layout.key;
  if (!arranged.has(key)) {
    arranged.set(key, redrawPaper(paper, layout, original).catch(() => {
      arranged.delete(key);
      return original;
    }));
  }
  return arranged.get(key);
}
