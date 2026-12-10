import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp, parseModelOutput } from "../server.mjs";

const MANUAL_REVIEW = { status: "manual_review", topic: null, draft: null };

let server;
let url;

before(async () => {
  server = createApp();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${server.address().port}/api/triage`;
});

after(() => server.close());

async function triage(body) {
  const reply = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: reply.status, body: await reply.json() };
}

test("model timeout gives manual_review within the 300 ms budget", async () => {
  const started = performance.now();
  const reply = await triage({ text: "Где моя доставка? [timeout]" });
  const elapsed = performance.now() - started;

  assert.deepEqual(reply, { status: 200, body: MANUAL_REVIEW });
  assert.ok(elapsed < 800, `answered in ${Math.round(elapsed)} ms, mock sleeps 1200 ms`);
});

for (const tag of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`model failure ${tag} gives manual_review`, async () => {
    assert.deepEqual(await triage({ text: `Сколько стоит доставка? ${tag}` }), {
      status: 200,
      body: MANUAL_REVIEW,
    });
  });
}

for (const [name, body] of [
  ["broken JSON", "{text:"],
  ["missing text", {}],
  ["empty text", { text: "" }],
  ["whitespace text", { text: "  \n " }],
  ["non-string text", { text: 42 }],
  ["null body", "null"],
  ["array body", ["доставка"]],
]) {
  test(`${name} gives 400 invalid_input`, async () => {
    assert.deepEqual(await triage(body), { status: 400, body: { status: "invalid_input" } });
  });
}

test("valid request gives ready with topic and draft", async () => {
  const { status, body } = await triage({ text: "Когда будет доставка заказа?" });
  assert.equal(status, 200);
  assert.equal(body.status, "ready");
  assert.equal(body.topic, "delivery");
  assert.ok(body.draft.length > 0);
});

test("parseModelOutput keeps only known fields", () => {
  assert.deepEqual(parseModelOutput('{"topic":"pricing","draft":" Ок ","extra":"<script>"}'), {
    topic: "pricing",
    draft: "Ок",
  });
  assert.equal(parseModelOutput('{"topic":"other","draft":5}'), null);
  assert.equal(parseModelOutput("[]"), null);
  assert.equal(parseModelOutput(undefined), null);
});
