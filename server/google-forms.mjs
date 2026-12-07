import { FORM_ROOT, formPayload } from "../public/model.mjs";

const VIEW_URL = FORM_ROOT + "/viewform?hl=ko";
const POST_URL = FORM_ROOT + "/formResponse?hl=ko";
const REQUEST_HEADERS = { Accept: "text/html", "Accept-Language": "ko,en;q=0.8" };

function attributes(tag) {
  return Object.fromEntries(Array.from(tag.matchAll(/\s([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gu),
    ([, key, quoted, single, unquoted]) => [key.toLowerCase(), quoted ?? single ?? unquoted]));
}

function hasRespondentForm(html) {
  return Array.from(html.matchAll(/<form\b[^>]*>/giu), ([tag]) => attributes(tag))
    .some(({ action, id }) => id === "mG61Hd" || /\/formResponse(?:[?"'&]|$)/u.test(action ?? ""));
}

function otherModeFromForm(html, entry) {
  const encoded = html.match(/\bFB_PUBLIC_LOAD_DATA_\s*=\s*(\[[\s\S]*?\]);\s*<\/script>/iu)?.[1];
  if (!encoded) return null;
  try {
    const items = JSON.parse(encoded)?.[1]?.[1];
    if (!Array.isArray(items)) return null;
    const entryId = entry.slice("entry.".length);
    for (const question of items) {
      if (!Array.isArray(question?.[4])) continue;
      const row = question[4].find((field) => String(field?.[0]) === entryId);
      const choices = row?.[1];
      if (!Array.isArray(choices)) continue;
      if (choices.some((choice) => choice?.[4] === 1 || choice?.[4] === true || choice?.[0] === "__other_option__")) return "custom";
      if (choices.some((choice) => choice?.[0] === "기타")) return "literal";
    }
  } catch {
    return null;
  }
  return null;
}

function submissionFields(html) {
  const fields = { fvv: "1", pageHistory: "0" };
  for (const [tag] of html.matchAll(/<input\b[^>]*>/giu)) {
    const { name, value } = attributes(tag);
    if (name === "fbzx" && /^-?\d+$/u.test(value)) fields[name] = value;
    if ((name === "fvv" || name === "pageHistory") && /^\d+(?:,\d+)*$/u.test(value)) fields[name] = value;
  }
  return fields;
}

function responseKind(status, html) {
  const hasForm = hasRespondentForm(html);
  const confirmationStyle = Array.from(html.matchAll(/<(?:div|main|section)\b[^>]*>/giu), ([tag]) => attributes(tag).class)
    .some((value) => value?.split(/\s+/u).some((css) => css === "vHW8K" || css === "freebirdFormviewerViewResponseConfirmationMessage"));
  const confirmationText = />(?:\s|&nbsp;)*(?:응답이\s*(?:기록|제출|접수)되었습니다|응답을\s*기록했습니다|Your response has been recorded)\s*\.?\s*</iu.test(html);
  if (status >= 200 && status < 300 && !hasForm && (confirmationStyle || confirmationText)) return "accepted";
  if (hasForm && (status === 400 || /aria-invalid\s*=\s*["']true["']/iu.test(html) ||
    /이 질문은 필수|필수 질문입니다|This is a required question/iu.test(html))) return "invalid";
  if (hasForm || [400, 401, 403, 404, 410].includes(status)) return "rejected";
  return "unknown";
}

export async function deliverLetter(letter, entries, fetcher = fetch) {
  const signal = AbortSignal.timeout(8000);
  let sent = false;
  try {
    const original = await fetcher(VIEW_URL, { headers: REQUEST_HEADERS, redirect: "manual", signal });
    if (!original.ok) return "unavailable";
    const form = await original.text();
    if (!hasRespondentForm(form)) return "unavailable";

    const knownMode = letter.relationship === "기타" ? otherModeFromForm(form, entries.relationship) : null;
    const fields = submissionFields(form);
    const post = async (mode) => {
      const body = formPayload(letter, entries, mode);
      for (const [name, value] of Object.entries(fields)) body.set(name, value);
      sent = true;
      let response = await fetcher(POST_URL, {
        method: "POST", body, headers: REQUEST_HEADERS, redirect: "manual", signal,
      });
      if ([301, 302, 303].includes(response.status) && response.headers.get("location")) {
        const redirect = new URL(response.headers.get("location"), POST_URL);
        const formResponse = new URL(POST_URL);
        if (redirect.origin !== formResponse.origin || redirect.pathname !== formResponse.pathname) return "unknown";
        response = await fetcher(redirect.href, { headers: REQUEST_HEADERS, redirect: "manual", signal });
      }
      if (response.status >= 300 && response.status < 400) return "unknown";
      return responseKind(response.status, await response.text());
    };

    const result = await post(knownMode ?? "literal");
    // An explicitly invalid answer can use the alternative Other format once.
    if (result === "invalid" && letter.relationship === "기타" && !knownMode) return await post("custom");
    return result;
  } catch {
    return sent ? "unknown" : "unavailable";
  }
}
