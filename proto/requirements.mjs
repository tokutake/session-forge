// 要件ログ: 声やテキストで伝えた要件を記録し、AI が作業を起こす元にする。追記専用。
import { randomUUID } from "node:crypto";

export const REQ_STATES = ["open", "in_progress", "review", "done", "rejected"];

export class RequirementLog {
  constructor({ clock = () => Date.now() } = {}) {
    this.clock = clock;
    this.events = []; // { reqId, type, at, ... } の追記専用ログ
  }

  add({ projectId, text, source = "text", authorId }) {
    if (!text || !text.trim()) throw new Error("empty requirement");
    if (!["voice", "text"].includes(source)) throw new Error("bad source");
    const reqId = randomUUID();
    this.events.push({ reqId, type: "created", at: this.clock(), projectId, text: text.trim(), source, authorId });
    return reqId;
  }

  transition(reqId, state, note = "") {
    if (!REQ_STATES.includes(state)) throw new Error("bad state");
    if (!this.events.some((e) => e.reqId === reqId)) throw new Error("not found");
    this.events.push({ reqId, type: "state", at: this.clock(), state, note });
  }

  // 現在の状態を組み立てる
  list(projectId) {
    const map = new Map();
    for (const e of this.events) {
      if (e.type === "created" && e.projectId === projectId) {
        map.set(e.reqId, { id: e.reqId, text: e.text, source: e.source, authorId: e.authorId, state: "open", history: [] });
      } else if (e.type === "state" && map.has(e.reqId)) {
        const r = map.get(e.reqId);
        r.state = e.state;
        r.history.push({ state: e.state, note: e.note, at: e.at });
      }
    }
    return [...map.values()];
  }

  // AI が次に着手するもの: 古い順に open
  nextOpen(projectId) {
    return this.list(projectId).find((r) => r.state === "open") ?? null;
  }
}
