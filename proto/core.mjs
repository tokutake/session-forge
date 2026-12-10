// 最小プロトタイプ: セッション/ターン/フォーク/台帳。ストレージはポートの背後にあり、ここではメモリ実装を使う。
import { randomUUID } from "node:crypto";

// ---- ポート(インターフェース) ----
export class MemorySessionRepo {
  constructor() { this.sessions = new Map(); }
  create(session) { this.sessions.set(session.id, session); return session; }
  get(id) { return this.sessions.get(id) ?? null; }
  appendTurn(id, turn) {
    const s = this.sessions.get(id);
    if (!s) throw new Error("session not found");
    s.turns.push(turn);
    return turn;
  }
}

export class MemoryLedgerRepo {
  constructor() { this.entries = []; } // 追記専用
  append(entry) { this.entries.push(Object.freeze({ id: randomUUID(), at: Date.now(), ...entry })); }
  balance(accountId) {
    return this.entries
      .filter((e) => e.accountId === accountId)
      .reduce((sum, e) => sum + e.amount, 0); // 金額は最小単位の整数
  }
}

function validCodeRef(ref) {
  if (ref == null) return null;
  if (typeof ref.repoUrl !== "string" || !/^(https:\/\/|git@|ssh:\/\/)/.test(ref.repoUrl)) throw new Error("bad repoUrl");
  if (typeof ref.commit !== "string" || !/^[0-9a-f]{7,64}$/.test(ref.commit)) throw new Error("bad commit");
  return { repoUrl: ref.repoUrl, commit: ref.commit };
}

// フォーク時点のコード状態: 親の履歴を遡って最後に記録された codeRef
export function latestCodeRef(turns) {
  for (let i = turns.length - 1; i >= 0; i--) if (turns[i].codeRef) return turns[i].codeRef;
  return null;
}

// ---- ドメイン ----
export class Forge {
  constructor({ sessions = new MemorySessionRepo(), ledger = new MemoryLedgerRepo() } = {}) {
    this.sessions = sessions;
    this.ledger = ledger;
  }

  createSession({ ownerId, accountId, visibility = "private" }) {
    return this.sessions.create({
      id: randomUUID(), ownerId, accountId, visibility,
      parent: null, // { sessionId, turnIndex }
      turns: [],
    });
  }

  // 閲覧権限: 所有者、public、unlisted(URLを知っている前提としてここでは閲覧可)
  canView(session, viewerId) {
    if (session.visibility !== "private") return true;
    return session.ownerId === viewerId;
  }

  // codeRef: コード状態はユーザーがセルフホストする git に置き、ここでは参照だけ持つ { repoUrl, commit }
  addTurn(sessionId, actorId, { input, output, cost = 0, codeRef = null }) {
    const s = this.sessions.get(sessionId);
    if (!s) throw new Error("session not found");
    if (s.ownerId !== actorId) throw new Error("only owner can append");
    if (cost > 0) this.charge(s.accountId, cost, { sessionId, actorId });
    return this.sessions.appendTurn(sessionId, {
      index: s.turns.length, input, output, cost, codeRef: validCodeRef(codeRef),
    });
  }

  // 指定ターンまでの履歴を参照で共有して新セッションを作る。課金はフォークした人の残高から。
  fork(sourceId, turnIndex, actorId, accountId) {
    const src = this.sessions.get(sourceId);
    if (!src) throw new Error("source not found");
    if (!this.canView(src, actorId)) throw new Error("not allowed to view");
    if (turnIndex < -1 || turnIndex >= src.turns.length) throw new Error("bad turn index");
    return this.sessions.create({
      id: randomUUID(), ownerId: actorId, accountId, visibility: "private",
      parent: { sessionId: sourceId, turnIndex },
      turns: [], // 履歴は親を参照して読む(コピーしない)
    });
  }

  // 親を辿ったターン列(フォーク元の履歴 + 自分のターン)
  history(sessionId) {
    const s = this.sessions.get(sessionId);
    if (!s) throw new Error("session not found");
    const parentPart = s.parent
      ? this.history(s.parent.sessionId).slice(0, s.parent.turnIndex + 1)
      : [];
    return [...parentPart, ...s.turns];
  }

  charge(accountId, cost, meta) {
    if (this.ledger.balance(accountId) < cost) throw new Error("insufficient credit");
    this.ledger.append({ accountId, type: "consume", amount: -cost, ...meta });
  }

  topUp(accountId, amount) {
    if (!Number.isInteger(amount) || amount <= 0) throw new Error("amount must be positive integer");
    this.ledger.append({ accountId, type: "topup", amount });
  }
}
