// 実行環境のポート: セッションの作業用の環境(仮想マシン、コンテナ)を起動・停止・復元する。
// 本番のアダプター(Cloudflare Sandboxes、Firecracker、AWS など)は同じメソッドを実装する。
//
//   start(sessionId, { codeRef })  -> { runnerId, state: "running" }
//   snapshot(runnerId)             -> { snapshotId }
//   restore(sessionId, snapshotId) -> { runnerId, state: "running" }
//   stop(runnerId)                 -> { state: "stopped" }
//   status(runnerId)               -> { state, sessionId, startedAt, ... }
//
// 待機時はゼロ課金の方針なので、使い終わったら必ず snapshot → stop し、再開は restore で行う。

import { randomUUID } from "node:crypto";

export class FakeComputeRunner {
  constructor({ clock = () => Date.now() } = {}) {
    this.clock = clock;
    this.runners = new Map();
    this.snapshots = new Map();
  }

  async start(sessionId, { codeRef = null } = {}) {
    const runnerId = randomUUID();
    this.runners.set(runnerId, { sessionId, codeRef, state: "running", startedAt: this.clock(), files: {} });
    return { runnerId, state: "running" };
  }

  async snapshot(runnerId) {
    const r = this.#get(runnerId);
    const snapshotId = randomUUID();
    this.snapshots.set(snapshotId, { sessionId: r.sessionId, codeRef: r.codeRef, files: { ...r.files } });
    return { snapshotId };
  }

  async restore(sessionId, snapshotId) {
    const snap = this.snapshots.get(snapshotId);
    if (!snap) throw new Error("snapshot not found");
    if (snap.sessionId !== sessionId) throw new Error("snapshot belongs to another session");
    const { runnerId } = await this.start(sessionId, { codeRef: snap.codeRef });
    this.runners.get(runnerId).files = { ...snap.files };
    return { runnerId, state: "running" };
  }

  async stop(runnerId) {
    this.#get(runnerId).state = "stopped";
    return { state: "stopped" };
  }

  async status(runnerId) {
    const { files, ...rest } = this.#get(runnerId);
    return rest;
  }

  // テスト用: 環境内のファイルを書き換える
  write(runnerId, path, content) {
    const r = this.#get(runnerId);
    if (r.state !== "running") throw new Error("runner is not running");
    r.files[path] = content;
  }

  read(runnerId, path) { return this.#get(runnerId).files[path]; }

  #get(runnerId) {
    const r = this.runners.get(runnerId);
    if (!r) throw new Error("runner not found");
    return r;
  }
}
