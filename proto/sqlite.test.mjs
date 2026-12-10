import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Forge } from "./core.mjs";
import { openDb, SqliteSessionRepo, SqliteLedgerRepo } from "./sqlite-adapters.mjs";

function makeForge(path) {
  const db = openDb(path);
  return { db, forge: new Forge({ sessions: new SqliteSessionRepo(db), ledger: new SqliteLedgerRepo(db) }) };
}

test("SQLite でもフォークと履歴の引き継ぎが動く", () => {
  const { forge: f } = makeForge();
  const s = f.createSession({ ownerId: "alice", accountId: "alice", visibility: "public" });
  f.addTurn(s.id, "alice", { input: "1", output: "1" });
  f.addTurn(s.id, "alice", { input: "2", output: "2" });
  const forked = f.fork(s.id, 0, "bob", "bob");
  f.addTurn(forked.id, "bob", { input: "bob", output: "x" });
  assert.deepEqual(f.history(forked.id).map((t) => t.input), ["1", "bob"]);
  assert.equal(f.history(s.id).length, 2);
});

test("SQLite の台帳で消費と残高不足の拒否が動く", () => {
  const { forge: f } = makeForge();
  const s = f.createSession({ ownerId: "alice", accountId: "team" });
  f.topUp("team", 100);
  f.addTurn(s.id, "alice", { input: "a", output: "A", cost: 40 });
  assert.equal(f.ledger.balance("team"), 60);
  assert.throws(() => f.addTurn(s.id, "alice", { input: "b", output: "B", cost: 500 }), /insufficient/);
  assert.equal(f.ledger.balance("team"), 60);
});

test("ファイルに保存すると、開き直しても残る", () => {
  const path = join(mkdtempSync(join(tmpdir(), "forge-")), "forge.db");
  const a = makeForge(path);
  const s = a.forge.createSession({ ownerId: "alice", accountId: "alice" });
  a.forge.topUp("alice", 10);
  a.forge.addTurn(s.id, "alice", { input: "keep", output: "me", cost: 3 });
  a.db.close();

  const b = makeForge(path);
  assert.equal(b.forge.history(s.id)[0].input, "keep");
  assert.equal(b.forge.ledger.balance("alice"), 7);
});
