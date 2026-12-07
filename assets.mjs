export function paperArt(key, thumbnail = false) {
  return "./assets/" + key + (thumbnail ? "-thumb" : "") + ".webp";
}
