import { test } from "node:test";
import assert from "node:assert/strict";
import { Forge, latestCodeRef } from "./core.mjs";
import { FakeComputeRunner } from "./compute.mjs";
import { RequirementLog } from "./requirements.mjs";
import { decideMerge } from "./merge-gate.mjs";
import { MemoryNotifier, WebhookNotifier, notificationFor } from "./notify.mjs";
import { pipelineTurn, voiceModeFor, toTurn } from "./voice.mjs";
import { createApp } from "./server.mjs";
import { openDb, SqliteSessionRepo, SqliteLedgerRepo } from "./sqlite-adapters.mjs";

// ---- 11. コード状態の参照 ----
test("ターンにコードの参照を付け、フォーク時点の状態を引ける", () => {
  const f = new Forge();
  const s = f.createSession({ ownerId: "a", accountId: "a", visibility: "public" });
  f.addTurn(s.id, "a", { input: "1", output: "1", codeRef: { repoUrl: "https://git.example/a/p", commit: "abc1234" } });
  f.addTurn(s.id, "a", { input: "2", output: "2" });
  f.addTurn(s.id, "a", { input: "3", output: "3", codeRef: { repoUrl: "https://git.example/a/p", commit: "def5678" } });
  const fk = f.fork(s.id, 1, "b", "b");
  assert.equal(latestCodeRef(f.history(fk.id)).commit, "abc1234");
  assert.equal(latestCodeRef(f.history(s.id)).commit, "def5678");
  assert.throws(() => f.addTurn(s.id, "a", { input: "x", output: "y", codeRef: { repoUrl: "file:///etc", commit: "abc1234" } }), /bad repoUrl/);
});

test("SQLite でもコードの参照が保存される", () => {
  const db = openDb();
  const f = new Forge({ sessions: new SqliteSessionRepo(db), ledger: new SqliteLedgerRepo(db) });
  const s = f.createSession({ ownerId: "a", accountId: "a" });
  f.addTurn(s.id, "a", { input: "1", output: "1", codeRef: { repoUrl: "git@git.example:a/p.git", commit: "abcdef0" } });
  assert.deepEqual(f.history(s.id)[0].codeRef, { repoUrl: "git@git.example:a/p.git", commit: "abcdef0" });
});

// ---- 10. 実行環境のポート ----
test("実行環境はスナップショットから復元でき、他セッションのものは使えない", async () => {
  const c = new FakeComputeRunner();
  const { runnerId } = await c.start("s1");
  c.write(runnerId, "a.txt", "hello");
  const { snapshotId } = await c.snapshot(runnerId);
  await c.stop(runnerId);
  assert.throws(() => c.write(runnerId, "a.txt", "x"), /not running/);
  const r2 = await c.restore("s1", snapshotId);
  assert.equal(c.read(r2.runnerId, "a.txt"), "hello");
  await assert.rejects(c.restore("s2", snapshotId), /another session/);
});

// ---- 13. 要件ログ ----
test("声で伝えた要件を記録し、AI が古い順に着手する", () => {
  const log = new RequirementLog();
  const r1 = log.add({ projectId: "p", text: "音声でフォークしたい", source: "voice", authorId: "u" });
  log.add({ projectId: "p", text: "デザインシステムを入れる", source: "text", authorId: "u" });
  assert.equal(log.nextOpen("p").id, r1);
  log.transition(r1, "in_progress", "PR作成中");
  assert.equal(log.nextOpen("p").text, "デザインシステムを入れる");
  assert.equal(log.list("p")[0].history[0].note, "PR作成中");
  assert.throws(() => log.add({ projectId: "p", text: " " }), /empty/);
});

// ---- 13. 自動マージの関門 ----
const goodPr = {
  projectId: "p", title: "t", author: "ai-builder",
  files: [{ path: "src/ui/button.js", additions: 20, deletions: 3 }],
  checks: [{ name: "test", status: "success" }],
  aiReview: { reviewer: "ai-reviewer", verdict: "approve" },
};
test("条件を満たせばマージ、満たさなければ差し戻し、慎重な領域は人間へ", () => {
  assert.equal(decideMerge(goodPr).action, "merge");
  assert.equal(decideMerge({ ...goodPr, checks: [{ name: "test", status: "failure" }] }).action, "fix");
  assert.equal(decideMerge({ ...goodPr, aiReview: { reviewer: "ai-builder", verdict: "approve" } }).action, "fix");
  assert.equal(decideMerge({ ...goodPr, checks: [] }).action, "fix");
  assert.equal(decideMerge({ ...goodPr, files: [{ path: "auth/login.js", additions: 1, deletions: 0 }] }).action, "human");
});

// ---- 14. 通知 ----
test("マージ判定の結果を通知に変換して送る", async () => {
  const n = new MemoryNotifier();
  await n.send(notificationFor(decideMerge(goodPr), goodPr));
  assert.equal(n.sent[0].kind, "merged");
  let posted;
  const w = new WebhookNotifier("https://hooks.example/x", async (url, init) => { posted = JSON.parse(init.body); return { ok: true }; });
  await w.send({ kind: "needs_human", title: "認証の変更", url: "https://x/pr/1" });
  assert.match(posted.text, /needs_human.*認証の変更/);
});

// ---- 12. 音声 ----
test("音声の方式はプロバイダーで決まり、パイプラインは文字起こしをターンにする", async () => {
  assert.equal(voiceModeFor("openai"), "native");
  assert.equal(voiceModeFor("anthropic"), "pipeline");
  const r = await pipelineTurn({
    audio: Buffer.from("x"), history: [],
    stt: async () => "こんにちは", llm: async (msgs) => `受け取り: ${msgs.at(-1).content}`, tts: async (t) => Buffer.from(t),
  });
  assert.equal(r.replyText, "受け取り: こんにちは");
  assert.deepEqual(toTurn(r, { mode: "pipeline" }).meta, { modality: "voice", mode: "pipeline" });
  const silent = await pipelineTurn({ audio: Buffer.alloc(0), history: [], stt: async () => "", llm: async () => "x", tts: async () => null });
  assert.equal(silent.skipped, true);
});

// ---- 9. HTTP API ----
async function withServer(fn) {
  const app = createApp({ forge: new Forge(), requirements: new RequirementLog() });
  await new Promise((r) => app.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const call = async (method, path, user, body) => {
    const res = await fetch(base + path, {
      method, headers: { "Content-Type": "application/json", ...(user ? { "X-User-Id": user } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  try { await fn(call); } finally { app.close(); }
}

test("HTTP: 作成、追記、フォーク、閲覧権限", () => withServer(async (call) => {
  assert.equal((await call("POST", "/sessions", null, {})).status, 401);
  const s = (await call("POST", "/sessions", "alice", { visibility: "public" })).body;
  assert.equal((await call("POST", `/sessions/${s.id}/turns`, "alice", { input: "1", output: "1" })).status, 201);
  assert.equal((await call("POST", `/sessions/${s.id}/turns`, "bob", { input: "x", output: "x" })).status, 403);
  const fk = await call("POST", `/sessions/${s.id}/fork`, "bob", { turnIndex: 0 });
  assert.equal(fk.status, 201);
  const got = await call("GET", `/sessions/${fk.body.id}`, "bob");
  assert.deepEqual(got.body.history.map((t) => t.input), ["1"]);
  // 非公開セッションは他人から見えない(存在も明かさない)
  const priv = (await call("POST", "/sessions", "alice", {})).body;
  assert.equal((await call("GET", `/sessions/${priv.id}`, "bob")).status, 404);
}));

test("HTTP: 要件の登録と一覧、空の要件は 400", () => withServer(async (call) => {
  assert.equal((await call("POST", "/projects/p1/requirements", "u", { text: "声で要件を入れる", source: "voice" })).status, 201);
  const list = await call("GET", "/projects/p1/requirements", "u");
  assert.equal(list.body[0].source, "voice");
  assert.equal((await call("POST", "/projects/p1/requirements", "u", { text: "" })).status, 400);
}));
