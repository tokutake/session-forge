// 通知のポート: できたら知らせる。アダプターは send(event) を実装する(Webhook、メール、プッシュなど)。
// event: { kind: "ready_for_review" | "merged" | "needs_human" | "failed", projectId, title, url?, summary? }

export const NOTIFY_KINDS = ["ready_for_review", "merged", "needs_human", "failed"];

export class MemoryNotifier {
  constructor() { this.sent = []; }
  async send(event) {
    if (!NOTIFY_KINDS.includes(event.kind)) throw new Error("bad kind");
    this.sent.push(event);
  }
}

// Webhook アダプター(Slack 互換の {text} を送る)。fetchImpl はテストで差し替える。
export class WebhookNotifier {
  constructor(url, fetchImpl = fetch) { this.url = url; this.fetchImpl = fetchImpl; }
  async send(event) {
    if (!NOTIFY_KINDS.includes(event.kind)) throw new Error("bad kind");
    const text = `[${event.kind}] ${event.title}${event.url ? ` ${event.url}` : ""}${event.summary ? `\n${event.summary}` : ""}`;
    const res = await this.fetchImpl(this.url, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }),
    });
    if (!res.ok) throw new Error(`webhook failed: ${res.status}`);
  }
}

// マージ判定の結果を通知に変換する
export function notificationFor(decision, pr) {
  const kind = { merge: "merged", fix: "failed", human: "needs_human" }[decision.action];
  return { kind, projectId: pr.projectId, title: pr.title, url: pr.url, summary: decision.reasons.join("\n") || undefined };
}
