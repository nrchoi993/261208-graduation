import { SetupError } from "./http.mjs";

const CREDENTIAL_NAMES = [
  ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
  ["KV_REST_API_URL", "KV_REST_API_TOKEN"],
];

function config() {
  const pair = CREDENTIAL_NAMES.map((names) => names.map((name) => process.env[name]?.trim()))
    .find(([endpoint, token]) => endpoint && token);
  if (!pair) throw new SetupError("redis_config");
  const [address, token] = pair;
  let endpoint;
  try {
    endpoint = new URL(address);
  } catch {
    throw new SetupError("redis_url");
  }
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password) throw new SetupError("redis_url");
  return { endpoint: endpoint.href, token };
}

export async function redis(...command) {
  const { endpoint, token } = config();
  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(command),
      redirect: "error",
      signal: AbortSignal.timeout(6500),
    });
  } catch {
    throw new SetupError("redis_unavailable");
  }
  if (response.status === 401 || response.status === 403) throw new SetupError("redis_access");
  if (response.status >= 500 || response.status === 429) throw new SetupError("redis_unavailable");
  const data = await response.json().catch(() => null);
  if (typeof data?.error === "string" && /read[- ]?only|noperm|noauth|wrongpass/iu.test(data.error)) {
    throw new SetupError("redis_access");
  }
  if (!response.ok || !data || data.error || !Object.hasOwn(data, "result")) throw new SetupError("redis_command");
  return data.result;
}
