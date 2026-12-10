import { test } from "node:test";
import assert from "node:assert/strict";
import { Forge } from "./core.mjs";

test("ターンを積むと履歴が順に並ぶ", () => {
  const f = new Forge();
  const s = f.createSession({ ownerId: "alice", accountId: "alice" });
  f.addTurn(s.id, "alice", { input: "a", output: "A" });
  f.addTurn(s.id, "alice", { input: "b", output: "B" });
  assert.deepEqual(f.history(s.id).map((t) => t.input), ["a", "b"]);
});

test("他人は非公開セッションに追記できない", () => {
  const f = new Forge();
  const s = f.createSession({ ownerId: "alice", accountId: "alice" });
  assert.throws(() => f.addTurn(s.id, "bob", { input: "x", output: "y" }), /only owner/);
});

test("公開セッションはフォークでき、指定ターンまでの履歴を引き継ぐ", () => {
  const f = new Forge();
  const s = f.createSession({ ownerId: "alice", accountId: "alice", visibility: "public" });
  f.addTurn(s.id, "alice", { input: "1", output: "1" });
  f.addTurn(s.id, "alice", { input: "2", output: "2" });
  f.addTurn(s.id, "alice", { input: "3", output: "3" });
  const forked = f.fork(s.id, 1, "bob", "bob");
  f.addTurn(forked.id, "bob", { input: "bob-4", output: "x" });
  assert.deepEqual(f.history(forked.id).map((t) => t.input), ["1", "2", "bob-4"]);
  // 元の履歴は変わらない
  assert.equal(f.history(s.id).length, 3);
  assert.deepEqual(forked.parent, { sessionId: s.id, turnIndex: 1 });
});

test("非公開セッションはフォークできない", () => {
  const f = new Forge();
  const s = f.createSession({ ownerId: "alice", accountId: "alice" });
  assert.throws(() => f.fork(s.id, -1, "bob", "bob"), /not allowed/);
});

test("台帳は残高の範囲で消費でき、不足は拒否される", () => {
  const f = new Forge();
  const s = f.createSession({ ownerId: "alice", accountId: "team-1" });
  f.topUp("team-1", 100);
  f.addTurn(s.id, "alice", { input: "a", output: "A", cost: 30 });
  assert.equal(f.ledger.balance("team-1"), 70);
  assert.throws(() => f.addTurn(s.id, "alice", { input: "b", output: "B", cost: 200 }), /insufficient/);
  assert.equal(f.ledger.balance("team-1"), 70);
});

test("フォークした人の残高から消費する", () => {
  const f = new Forge();
  const s = f.createSession({ ownerId: "alice", accountId: "alice", visibility: "public" });
  f.topUp("alice", 50);
  f.topUp("bob", 50);
  const forked = f.fork(s.id, -1, "bob", "bob");
  f.addTurn(forked.id, "bob", { input: "x", output: "y", cost: 10 });
  assert.equal(f.ledger.balance("bob"), 40);
  assert.equal(f.ledger.balance("alice"), 50);
});

test("台帳の金額は整数だけを受け付ける", () => {
  const f = new Forge();
  assert.throws(() => f.topUp("a", 1.5), /positive integer/);
});
