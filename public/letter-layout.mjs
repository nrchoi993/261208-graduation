import { paperArt } from "./assets.mjs";

const LETTER_WIDTH = 180;
export const LETTER_LAYOUTS = [
  { key: "square", label: "1:1", width: LETTER_WIDTH, height: LETTER_WIDTH, margin: 5, ornamentScale: .74, gap: 4 },
  { key: "portrait", label: "3:4", width: LETTER_WIDTH, height: 240, margin: 5, ornamentScale: .9, gap: 5 },
  { key: "a4", label: "A4", width: LETTER_WIDTH, height: 254.5714, margin: 5, ornamentScale: 1, gap: 5.5 },
];

const A4 = LETTER_LAYOUTS.at(-1);
const MIN_COMPACT_BODY_PT = 15.5;
const SOURCE_WIDTH = 1055;
const SOURCE_HEIGHT = 1491;

export function chooseLetterFormat(fitsAtSize) {
  return LETTER_LAYOUTS.slice(0, -1).find((format) => fitsAtSize(format, MIN_COMPACT_BODY_PT)) ?? A4;
}

export function compactLetterFormat(layout, tight = false) {
  return {
    ...layout,
    ornamentScale: layout.ornamentScale * (tight ? .43 : .66),
    gap: tight ? 1.25 : 2.3,
    side: tight ? "8%" : "9%",
    lineHeight: tight ? 1.23 : 1.43,
  };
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
  // The sky has no corner columns. Its full-width strips can still get shorter on compact layouts.
  const scale = layout.ornamentScale;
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
  const grid = artworkGrid(paper, layout);
  const mapPosition = (fraction) =>
    layout.margin + remapY(fraction * SOURCE_HEIGHT, grid.sourceY, grid.targetY) / grid.height * grid.artHeightMm;
  return {
    top: mapPosition(paper.textBounds[0]),
    bottom: layout.height - mapPosition(paper.textBounds[1]),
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
  const key = paper.key + "/" + layout.key + "/" + layout.ornamentScale;
  if (!arranged.has(key)) {
    arranged.set(key, redrawPaper(paper, layout, original).catch(() => {
      arranged.delete(key);
      return original;
    }));
  }
  return arranged.get(key);
}
