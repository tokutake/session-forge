// 対応プロバイダーの定義、キーの判定と検証、OpenRouter の OAuth (PKCE)。
// 接頭辞は慣習であり仕様の保証はない。判定は候補を絞るだけで、確定は verifyKey で行う。
import { createHash, randomBytes } from "node:crypto";

export const PROVIDERS = {
  openai: {
    name: "OpenAI",
    auth: ["api_key"],
    keyPrefixes: ["sk-proj-", "sk-svcacct-", "sk-"],
    verify: { url: "https://api.openai.com/v1/models", headers: (k) => ({ Authorization: `Bearer ${k}` }) },
  },
  anthropic: {
    name: "Anthropic",
    auth: ["api_key"],
    keyPrefixes: ["sk-ant-"],
    verify: {
      url: "https://api.anthropic.com/v1/models",
      headers: (k) => ({ "x-api-key": k, "anthropic-version": "2023-06-01" }),
    },
  },
  gemini: {
    name: "Gemini",
    auth: ["api_key"], // Google の OAuth は別途 Cloud 側の設定が必要なため、初期は未対応
    keyPrefixes: ["AIza"],
    verify: {
      url: "https://generativelanguage.googleapis.com/v1beta/models",
      headers: (k) => ({ "x-goog-api-key": k }),
    },
  },
  openrouter: {
    name: "OpenRouter",
    auth: ["api_key", "oauth_pkce"],
    keyPrefixes: ["sk-or-v1-", "sk-or-"],
    verify: { url: "https://openrouter.ai/api/v1/auth/key", headers: (k) => ({ Authorization: `Bearer ${k}` }) },
  },
};

// 最も長く一致する接頭辞を採用。"sk-" だけの一致は確定させず候補として返す。
export function detectProvider(key) {
  const k = (key || "").trim();
  let best = null;
  let bestLen = -1;
  for (const [id, p] of Object.entries(PROVIDERS)) {
    for (const prefix of p.keyPrefixes) {
      if (k.startsWith(prefix) && prefix.length > bestLen) {
        best = id;
        bestLen = prefix.length;
      }
    }
  }
  if (best === "openai" && bestLen === "sk-".length) return { provider: null, candidates: ["openai"] };
  return { provider: best, candidates: best ? [best] : [] };
}

// 実際に一覧 API を呼んで確かめる。fetchImpl はテストで差し替える。
export async function verifyKey(providerId, key, fetchImpl = fetch) {
  const p = PROVIDERS[providerId];
  if (!p) throw new Error(`unknown provider: ${providerId}`);
  const res = await fetchImpl(p.verify.url, { headers: p.verify.headers(key) });
  return { ok: res.ok, status: res.status };
}

// 判定 → 候補を順に検証。どれも通らなければ null。
export async function identifyKey(key, fetchImpl = fetch) {
  const { provider, candidates } = detectProvider(key);
  const order = provider ? [provider] : candidates.length ? candidates : Object.keys(PROVIDERS);
  for (const id of order) {
    const r = await verifyKey(id, key, fetchImpl);
    if (r.ok) return id;
  }
  return null;
}

// ---- OpenRouter OAuth (PKCE) ----
const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function createPkce() {
  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
}

// verifier と state はサーバー側のセッションに保存し、ブラウザには渡さない。
export function openRouterAuthUrl({ callbackUrl, challenge, state }) {
  const u = new URL("https://openrouter.ai/auth");
  u.searchParams.set("callback_url", callbackUrl);
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("code_challenge_method", "S256");
  if (state) u.searchParams.set("state", state);
  return u.toString();
}

export async function exchangeOpenRouterCode({ code, verifier }, fetchImpl = fetch) {
  const res = await fetchImpl("https://openrouter.ai/api/v1/auth/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
  });
  if (!res.ok) throw new Error(`exchange failed: ${res.status}`);
  const body = await res.json();
  if (!body.key) throw new Error("no key in response");
  return body.key;
}
