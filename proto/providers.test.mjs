import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  detectProvider, verifyKey, identifyKey, createPkce, openRouterAuthUrl, exchangeOpenRouterCode,
} from "./providers.mjs";

test("接頭辞で候補を絞る", () => {
  assert.equal(detectProvider("sk-ant-api03-x").provider, "anthropic");
  assert.equal(detectProvider("sk-or-v1-x").provider, "openrouter");
  assert.equal(detectProvider("sk-proj-x").provider, "openai");
  assert.equal(detectProvider("AIzaSyx").provider, "gemini");
  assert.deepEqual(detectProvider("sk-x"), { provider: null, candidates: ["openai"] });
  assert.deepEqual(detectProvider("???"), { provider: null, candidates: [] });
});

// 偽の fetch: 指定した URL だけ 200 を返す
const fakeFetch = (okUrl, seen = []) => async (url, init) => {
  seen.push({ url, init });
  return { ok: url === okUrl, status: url === okUrl ? 200 : 401 };
};

test("検証は各社の一覧 API に正しいヘッダーで問い合わせる", async () => {
  const seen = [];
  const r = await verifyKey("anthropic", "sk-ant-k", fakeFetch("https://api.anthropic.com/v1/models", seen));
  assert.equal(r.ok, true);
  assert.equal(seen[0].init.headers["x-api-key"], "sk-ant-k");

  const seen2 = [];
  await verifyKey("gemini", "AIzaK", fakeFetch("x", seen2));
  assert.equal(seen2[0].init.headers["x-goog-api-key"], "AIzaK");
});

test("接頭辞で決まらないキーは全候補を試す", async () => {
  const id = await identifyKey("weird-key", fakeFetch("https://openrouter.ai/api/v1/auth/key"));
  assert.equal(id, "openrouter");
  assert.equal(await identifyKey("weird-key", fakeFetch("none")), null);
});

test("PKCE の challenge は verifier の SHA-256 (base64url)", () => {
  const { verifier, challenge } = createPkce();
  const expected = createHash("sha256").update(verifier).digest("base64url");
  assert.equal(challenge, expected);
  const url = new URL(openRouterAuthUrl({ callbackUrl: "https://x/cb", challenge, state: "s1" }));
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("state"), "s1");
});

test("OpenRouter の code をキーに交換する", async () => {
  let body;
  const f = async (url, init) => {
    body = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ key: "sk-or-v1-new" }) };
  };
  const key = await exchangeOpenRouterCode({ code: "c", verifier: "v" }, f);
  assert.equal(key, "sk-or-v1-new");
  assert.deepEqual(body, { code: "c", code_verifier: "v", code_challenge_method: "S256" });
});
