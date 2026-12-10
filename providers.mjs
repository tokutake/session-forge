// プロバイダー定義と、貼り付けられたキーの判定ロジック(草案)

export const PROVIDERS = {
  openai: {
    name: "OpenAI",
    auth: ["api_key"], // 調査時点で、第三者アプリ向けのユーザーOAuthは確認できず
    keyPrefixes: ["sk-proj-", "sk-"], // 慣習上の接頭辞。仕様として保証されるものではない
    verifyUrl: "https://api.openai.com/v1/models",
    authHeader: (k) => `Authorization: Bearer ${k}`,
  },
  anthropic: {
    name: "Anthropic",
    auth: ["api_key"], // 調査時点で、APIを第三者が呼ぶためのユーザーOAuthは確認できず
    keyPrefixes: ["sk-ant-"],
    verifyUrl: "https://api.anthropic.com/v1/models",
    authHeader: (k) => `x-api-key: ${k}`,
  },
  openrouter: {
    name: "OpenRouter",
    auth: ["api_key", "oauth_pkce"], // OAuth PKCE に対応
    keyPrefixes: ["sk-or-v1-", "sk-or-"],
    verifyUrl: "https://openrouter.ai/api/v1/auth/key",
    authHeader: (k) => `Authorization: Bearer ${k}`,
  },
};

// 接頭辞だけでは判定が曖昧なので(例: "sk-" は OpenAI の旧形式と他社の両方に当たりうる)、
// 最も長く一致する接頭辞を優先する。判定できない場合は null を返し、ユーザーに選ばせる。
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
  // "sk-" だけの一致は OpenAI 専用とは限らないので、確定扱いにしない
  if (best === "openai" && bestLen === "sk-".length) return { provider: null, ambiguous: ["openai"] };
  return { provider: best, ambiguous: [] };
}

// 最終的な判定は、接頭辞ではなく実際に一覧APIを叩いて確かめる(検証は呼び出し側で行う)。
export async function verifyKey(providerId, key, fetchImpl = fetch) {
  const p = PROVIDERS[providerId];
  const headers = {};
  if (providerId === "anthropic") {
    headers["x-api-key"] = key;
    headers["anthropic-version"] = "2023-06-01";
  } else {
    headers["Authorization"] = `Bearer ${key}`;
  }
  const res = await fetchImpl(p.verifyUrl, { headers });
  return res.ok;
}
