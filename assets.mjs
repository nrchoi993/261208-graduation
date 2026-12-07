export function paperArt(key, thumbnail = false) {
  const path = "./assets/" + key + (thumbnail ? "-thumb" : "") + ".webp";
  return new URL(path, import.meta.url).href;
}
