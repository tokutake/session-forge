// SQLite 版のアダプター。ポート(SessionRepo / LedgerRepo)と同じ形で差し替えられる。
// 標準的なSQLだけを使い、他のDB(Postgres など)へ移しやすくしてある。
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

export function openDb(path = ":memory:") {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      visibility TEXT NOT NULL,
      parent_session_id TEXT,
      parent_turn_index INTEGER
    );
    CREATE TABLE IF NOT EXISTS turns (
      session_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      input TEXT NOT NULL,
      output TEXT NOT NULL,
      cost INTEGER NOT NULL,
      code_repo TEXT,
      code_commit TEXT,
      PRIMARY KEY (session_id, idx)
    );
    CREATE TABLE IF NOT EXISTS ledger (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      type TEXT NOT NULL,
      amount INTEGER NOT NULL,
      session_id TEXT,
      actor_id TEXT,
      at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ledger_account ON ledger (account_id);
  `);
  return db;
}

export class SqliteSessionRepo {
  constructor(db) { this.db = db; }

  create(s) {
    this.db
      .prepare(
        "INSERT INTO sessions (id, owner_id, account_id, visibility, parent_session_id, parent_turn_index) VALUES (?,?,?,?,?,?)"
      )
      .run(s.id, s.ownerId, s.accountId, s.visibility, s.parent?.sessionId ?? null, s.parent?.turnIndex ?? null);
    return this.get(s.id);
  }

  get(id) {
    const row = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
    if (!row) return null;
    const turns = this.db
      .prepare("SELECT idx, input, output, cost, code_repo, code_commit FROM turns WHERE session_id = ? ORDER BY idx")
      .all(id)
      .map((t) => ({
        index: t.idx, input: t.input, output: t.output, cost: t.cost,
        codeRef: t.code_repo ? { repoUrl: t.code_repo, commit: t.code_commit } : null,
      }));
    return {
      id: row.id, ownerId: row.owner_id, accountId: row.account_id, visibility: row.visibility,
      parent: row.parent_session_id ? { sessionId: row.parent_session_id, turnIndex: row.parent_turn_index } : null,
      turns,
    };
  }

  appendTurn(id, turn) {
    this.db
      .prepare("INSERT INTO turns (session_id, idx, input, output, cost, code_repo, code_commit) VALUES (?,?,?,?,?,?,?)")
      .run(id, turn.index, turn.input, turn.output, turn.cost, turn.codeRef?.repoUrl ?? null, turn.codeRef?.commit ?? null);
    return turn;
  }
}

export class SqliteLedgerRepo {
  constructor(db) { this.db = db; }

  append(e) {
    this.db
      .prepare("INSERT INTO ledger (id, account_id, type, amount, session_id, actor_id, at) VALUES (?,?,?,?,?,?,?)")
      .run(randomUUID(), e.accountId, e.type, e.amount, e.sessionId ?? null, e.actorId ?? null, Date.now());
  }

  balance(accountId) {
    const row = this.db.prepare("SELECT COALESCE(SUM(amount), 0) AS total FROM ledger WHERE account_id = ?").get(accountId);
    return Number(row.total);
  }
}
