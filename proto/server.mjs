// Web の入口(HTTP API)。依存はすべて注入する。
// 注意: 試作のため、利用者は X-User-Id ヘッダーで識別している。本番では認証(OAuth ログインなど)に置き換える。
import http from "node:http";

const json = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
};

async function readBody(req, limit = 1_000_000) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error("body too large"), { status: 413 });
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw Object.assign(new Error("invalid json"), { status: 400 }); }
}

const ERROR_STATUS = [
  [/not found/, 404],
  [/only owner|not allowed/, 403],
  [/insufficient/, 402],
  [/bad |empty |must be/, 400],
];

export function createApp({ forge, requirements }) {
  const routes = [
    ["POST", /^\/sessions$/, async (u, body) => {
      const s = forge.createSession({ ownerId: u, accountId: body.accountId ?? u, visibility: body.visibility ?? "private" });
      return [201, publicSession(s)];
    }],
    ["GET", /^\/sessions\/([\w-]+)$/, async (u, _b, [id]) => {
      const s = forge.sessions.get(id);
      if (!s || !forge.canView(s, u)) throw new Error("session not found"); // 見えないものは存在も明かさない
      return [200, { ...publicSession(s), history: forge.history(id) }];
    }],
    ["POST", /^\/sessions\/([\w-]+)\/turns$/, async (u, body, [id]) => {
      const t = forge.addTurn(id, u, { input: body.input, output: body.output, codeRef: body.codeRef ?? null });
      return [201, t];
    }],
    ["POST", /^\/sessions\/([\w-]+)\/fork$/, async (u, body, [id]) => {
      const turnIndex = Number.isInteger(body.turnIndex) ? body.turnIndex : -1;
      const s = forge.fork(id, turnIndex, u, body.accountId ?? u);
      return [201, publicSession(s)];
    }],
    ["POST", /^\/projects\/([\w-]+)\/requirements$/, async (u, body, [projectId]) => {
      const id = requirements.add({ projectId, text: body.text, source: body.source ?? "text", authorId: u });
      return [201, { id }];
    }],
    ["GET", /^\/projects\/([\w-]+)\/requirements$/, async (_u, _b, [projectId]) => [200, requirements.list(projectId)]],
  ];

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://local");
      const route = routes.find(([m, re]) => m === req.method && re.test(url.pathname));
      if (!route) return json(res, 404, { error: "no route" });
      const user = req.headers["x-user-id"];
      if (!user) return json(res, 401, { error: "missing X-User-Id" });
      const body = req.method === "POST" ? await readBody(req) : {};
      const params = url.pathname.match(route[1]).slice(1);
      const [status, out] = await route[2](String(user), body, params);
      json(res, status, out);
    } catch (e) {
      const status = e.status ?? ERROR_STATUS.find(([re]) => re.test(e.message))?.[1] ?? 500;
      json(res, status, { error: status === 500 ? "internal error" : e.message });
    }
  });
}

function publicSession(s) {
  return { id: s.id, ownerId: s.ownerId, visibility: s.visibility, parent: s.parent, turnCount: s.turns.length };
}
