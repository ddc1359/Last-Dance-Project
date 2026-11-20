import { test } from "node:test";
import assert from "node:assert/strict";

process.env.ALLOWED_ORIGINS = "http://localhost:3000";
const { createApp } = await import("../server.js");

// 테스트마다 새 서버를 띄워 요청 횟수 제한이 서로 섞이지 않게 한다.
async function withServer(env, fn) {
  const saved = {};
  for (const [k, v] of Object.entries(env)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
  const server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const postGemini = (base, body) =>
  fetch(`${base}/api/gemini`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

test("헬스 체크가 응답한다", () =>
  withServer({}, async (base) => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
  }));

test("허용한 출처에만 CORS 헤더를 준다", () =>
  withServer({}, async (base) => {
    const ok = await fetch(`${base}/api/health`, {
      headers: { Origin: "http://localhost:3000" },
    });
    assert.equal(ok.headers.get("access-control-allow-origin"), "http://localhost:3000");
    const bad = await fetch(`${base}/api/health`, {
      headers: { Origin: "https://evil.example" },
    });
    assert.equal(bad.headers.get("access-control-allow-origin"), null);
  }));

test("빈 프롬프트는 외부 API를 부르지 않고 400을 돌려준다", () =>
  withServer({}, async (base) => {
    assert.equal((await postGemini(base, { prompt: "  " })).status, 400);
  }));

test("너무 긴 프롬프트는 413을 돌려준다", () =>
  withServer({}, async (base) => {
    assert.equal((await postGemini(base, { prompt: "가".repeat(8001) })).status, 413);
  }));

test("AI 요청은 일반 제한보다 먼저, AI 전용 제한(2회)을 넘으면 429", () =>
  withServer({ RATE_LIMIT_PER_MIN: "100", LLM_RATE_LIMIT_PER_MIN: "2" }, async (base) => {
    assert.equal((await postGemini(base, {})).status, 400);
    assert.equal((await postGemini(base, {})).status, 400);
    const blocked = await postGemini(base, {});
    assert.equal(blocked.status, 429);
    // 일반 API는 아직 제한에 걸리지 않아야 한다.
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
  }));

test("일반 요청도 제한(3회)을 넘으면 429", () =>
  withServer({ RATE_LIMIT_PER_MIN: "3" }, async (base) => {
    for (let i = 0; i < 3; i++) {
      assert.equal((await fetch(`${base}/api/health`)).status, 200);
    }
    assert.equal((await fetch(`${base}/api/health`)).status, 429);
  }));
