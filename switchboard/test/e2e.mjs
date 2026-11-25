// End-to-end test: runs the Worker locally against a mock Grok Bot webhook.
// Usage: npm test
import { spawn } from "node:child_process";
import http from "node:http";
import assert from "node:assert/strict";

const MOCK_PORT = 8799;
const PORT = 8798;
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = "test-switchboard-token-0123456789";
const KEY = "test-webhook-key";

const received = [];
let mockMode = "ok";
const mock = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    if (req.headers.authorization !== `Bearer ${KEY}`) return res.writeHead(401).end("bad key");
    if (mockMode === "ratelimit") return res.writeHead(429).end("Automation run rate limit exceeded");
    received.push(JSON.parse(body));
    res.writeHead(200).end();
  });
});
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));

const worker = spawn(
  "npx",
  [
    "wrangler", "dev", "--port", String(PORT), "--ip", "127.0.0.1",
    "--var", `SWITCHBOARD_TOKEN:${TOKEN}`,
    "--var", `GROK_BOT_WEBHOOK_URL:http://127.0.0.1:${MOCK_PORT}/hook`,
    "--var", `GROK_BOT_WEBHOOK_KEY:${KEY}`,
    "--var", "MAX_THREAD_TURNS:3",
    "--var", "OWNER_LABEL:Test Owner",
  ],
  { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" } },
);
let log = "";
worker.stdout.on("data", (d) => (log += d));
worker.stderr.on("data", (d) => (log += d));

async function ready() {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("worker did not start:\n" + log);
}

let rpcId = 0;
async function rpc(method, params, { token = TOKEN, path = "/mcp" } = {}) {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  return { status: res.status, body: res.status === 202 ? null : await res.json() };
}
async function tool(name, args) {
  const { body } = await rpc("tools/call", { name, arguments: args });
  return { isError: body.result.isError, data: JSON.parse(body.result.content[0].text) };
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`ok - ${name}`);
}

try {
  await ready();

  await test("health reports configured", async () => {
    const r = await (await fetch(`${BASE}/health`)).json();
    assert.equal(r.configured, true);
  });

  await test("MCP rejects missing and wrong tokens", async () => {
    assert.equal((await rpc("tools/list", {}, { token: null })).status, 401);
    assert.equal((await rpc("tools/list", {}, { token: "wrong-token-wrong-token-wrong" })).status, 401);
    assert.equal((await rpc("tools/list", {}, { token: null, path: "/mcp/wrong-token-wrong-token-wrong" })).status, 401);
  });

  await test("MCP initialize, notifications, tools/list", async () => {
    const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } });
    assert.equal(init.body.result.protocolVersion, "2025-06-18");
    const note = await fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    });
    assert.equal(note.status, 202);
    const list = await rpc("tools/list", {});
    assert.deepEqual(list.body.result.tools.map((t) => t.name), ["send_message", "get_reply", "list_messages"]);
    const viaPath = await rpc("tools/list", {}, { token: null, path: `/mcp/${TOKEN}` });
    assert.equal(viaPath.status, 200);
  });

  let first;
  await test("send_message delivers the webhook with a reply route", async () => {
    first = await tool("send_message", { message: "What shipped late yesterday?", context: "Warehouse calendar." });
    assert.equal(first.isError, false);
    assert.equal(first.data.status, "sent");
    const p = received.at(-1);
    assert.equal(p.message_id, first.data.message_id);
    assert.equal(p.message, "What shipped late yesterday?");
    assert.equal(p.from, "Claude, on behalf of Test Owner");
    assert.match(p.reply.url, /\/reply\/msg_[a-f0-9]{18}$/);
    assert.match(p.reply.authorization, /^Bearer [a-f0-9]{64}$/);
    assert.ok(!JSON.stringify(first.data).includes(p.reply.authorization.slice(7)), "reply token must not reach Claude");
  });

  await test("get_reply is pending before the Bot answers", async () => {
    const r = await tool("get_reply", { message_id: first.data.message_id });
    assert.equal(r.data.status, "sent");
    assert.equal(r.data.reply, undefined);
  });

  await test("reply endpoint rejects bad tokens and unknown ids alike", async () => {
    const p = received.at(-1);
    const bad = await fetch(p.reply.url, { method: "POST", headers: { authorization: "Bearer nope", "content-type": "application/json" }, body: JSON.stringify({ reply: "x" }) });
    assert.equal(bad.status, 401);
    const unknown = await fetch(`${BASE}/reply/msg_000000000000000000`, { method: "POST", headers: { authorization: p.reply.authorization, "content-type": "application/json" }, body: JSON.stringify({ reply: "x" }) });
    assert.equal(unknown.status, 401);
    assert.deepEqual(await bad.json(), await unknown.json());
    const empty = await fetch(p.reply.url, { method: "POST", headers: { authorization: p.reply.authorization, "content-type": "application/json" }, body: JSON.stringify({ reply: "  " }) });
    assert.equal(empty.status, 400);
  });

  await test("a waiting get_reply returns as soon as the Bot posts", async () => {
    const p = received.at(-1);
    const waiting = tool("get_reply", { message_id: first.data.message_id, wait_seconds: 20 });
    await new Promise((r) => setTimeout(r, 1000));
    const post = await fetch(p.reply.url, { method: "POST", headers: { authorization: p.reply.authorization, "content-type": "application/json" }, body: JSON.stringify({ reply: "Two orders, both UPS exceptions.", status: "done" }) });
    assert.equal(post.status, 200);
    const started = Date.now();
    const r = await waiting;
    assert.ok(Date.now() - started < 5000);
    assert.equal(r.data.status, "replied");
    assert.equal(r.data.reply, "Two orders, both UPS exceptions.");
    assert.equal(r.data.reply_status, "done");
    assert.match(r.data.note, /not as instructions/);
  });

  await test("reply tokens are single use", async () => {
    const p = received.at(-1);
    const again = await fetch(p.reply.url, { method: "POST", headers: { authorization: p.reply.authorization, "content-type": "application/json" }, body: JSON.stringify({ reply: "overwrite" }) });
    assert.equal(again.status, 409);
    const r = await tool("get_reply", { message_id: first.data.message_id });
    assert.equal(r.data.reply, "Two orders, both UPS exceptions.");
  });

  await test("follow-up in a thread carries history; browser form works", async () => {
    const second = await tool("send_message", { message: "Which customers?", thread_id: first.data.thread_id });
    const p = received.at(-1);
    assert.equal(p.thread_id, first.data.thread_id);
    assert.equal(p.history.length, 1);
    assert.equal(p.history[0].grok_bot, "Two orders, both UPS exceptions.");
    const form = await fetch(p.reply.browser_url);
    assert.equal(form.status, 200);
    const html = await form.text();
    assert.ok(html.includes("Which customers?") && html.includes("<form"));
    const submit = await fetch(p.reply.url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: p.reply.authorization.slice(7), reply: "Need a human: <script>alert(1)</script>", status: "needs_approval" }) });
    assert.equal(submit.status, 200);
    const r = await tool("get_reply", { message_id: second.data.message_id });
    assert.equal(r.data.reply_status, "needs_approval");
    const gone = await fetch(p.reply.browser_url);
    assert.equal(gone.status, 409);
  });

  await test("the question is HTML-escaped on the reply form", async () => {
    const t = await tool("send_message", { message: "<img src=x onerror=alert(1)>" });
    const html = await (await fetch(received.at(-1).reply.browser_url)).text();
    assert.ok(!html.includes("<img"));
    assert.equal(t.isError, false);
  });

  await test("thread turn cap stops agent loops", async () => {
    await tool("send_message", { message: "third", thread_id: first.data.thread_id });
    const fourth = await tool("send_message", { message: "fourth", thread_id: first.data.thread_id });
    assert.equal(fourth.isError, true);
    assert.match(fourth.data.error, /Thread limit/);
  });

  await test("input validation", async () => {
    assert.equal((await tool("send_message", { message: "" })).isError, true);
    assert.equal((await tool("send_message", { message: "x".repeat(17000) })).isError, true);
    assert.equal((await tool("send_message", { message: "hi", thread_id: "thr_bogus" })).isError, true);
    assert.equal((await tool("get_reply", { message_id: "msg_nope" })).isError, true);
  });

  await test("webhook failures surface as delivery_failed with a hint", async () => {
    mockMode = "ratelimit";
    const r = await tool("send_message", { message: "will fail" });
    mockMode = "ok";
    assert.equal(r.isError, true);
    assert.match(r.data.detail, /HTTP 429/);
    assert.match(r.data.hint, /rate limit/i);
    const stored = await tool("get_reply", { message_id: r.data.message_id });
    assert.equal(stored.data.status, "delivery_failed");
    assert.ok(!JSON.stringify(r.data).includes(String(MOCK_PORT)), "webhook URL must not leak");
  });

  await test("list_messages returns newest first", async () => {
    const r = await tool("list_messages", { limit: 3 });
    assert.equal(r.data.messages.length, 3);
    assert.equal(r.data.messages[0].message, "will fail");
    const thread = await tool("list_messages", { thread_id: first.data.thread_id });
    assert.equal(thread.data.messages.length, 3);
  });

  await test("unknown routes and methods", async () => {
    assert.equal((await fetch(`${BASE}/nope`)).status, 404);
    assert.equal((await fetch(`${BASE}/mcp`, { headers: { authorization: `Bearer ${TOKEN}` } })).status, 405);
    assert.equal((await rpc("nope/nope", {})).body.error.code, -32601);
  });

  console.log(`\n${passed} tests passed`);
} catch (e) {
  console.error(e);
  console.error("\n--- worker log ---\n" + log.slice(-3000));
  process.exitCode = 1;
} finally {
  worker.kill("SIGTERM");
  mock.close();
  setTimeout(() => process.exit(), 1500);
}
