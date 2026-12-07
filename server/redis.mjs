const URL_NAMES = ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL"];
const TOKEN_NAMES = ["UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_TOKEN"];

function envValue(names) {
  return names.map((name) => process.env[name]).find(Boolean);
}

export async function redis(...command) {
  const endpoint = envValue(URL_NAMES);
  const token = envValue(TOKEN_NAMES);
  if (!endpoint || !token || new URL(endpoint).protocol !== "https:") {
    throw new Error("Redis connection missing");
  }
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    redirect: "error",
    signal: AbortSignal.timeout(6500),
  });
  const data = response.ok ? await response.json() : null;
  if (!data || data.error || !Object.hasOwn(data, "result")) throw new Error("Redis command failed");
  return data.result;
}
