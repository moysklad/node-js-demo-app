// Интеграционный тест: глобальные кнопки через существующий HTTP-маршрут с JWT.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import { createVendorEndpointRouter } from "../../src/api/vendor-endpoint";
import { config } from "../../src/lib/config/config";
import { JwtReplay } from "../../src/lib/security/jwt-replay-repository";
import { vendorApi } from "../../src/lib/integrations/vendor-api";

const secret = "test-global-buttons-secret-32-characters";
const path = "/api/moysklad/vendor/1.0/apps/app-1/account-1/button";

async function listen(server: http.Server): Promise<string> {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function close(server: http.Server): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

function application(): http.Server {
  config.secretKey = secret;
  const used = new Set<string>();
  JwtReplay.configureRepository({ async register(jti: string) {
    if (used.has(jti)) return false;
    used.add(jti);
    return true;
  } });
  const app = express();
  app.use(express.json(), createVendorEndpointRouter());
  return http.createServer(app);
}

function token(key = secret): string {
  return jwt.sign({ sub: "app", jti: randomUUID() }, key, { expiresIn: 300 });
}

async function click(baseUrl: string, body: object, auth: string | null = token()) {
  return fetch(baseUrl + path, { method: "POST", headers: {
    "Content-Type": "application/json", ...(auth == null ? {} : { Authorization: `Bearer ${auth}` })
  }, body: JSON.stringify(body) });
}

test("глобальные ответы не требуют документа; маршрут проверяет JWT и сохраняет локальные кнопки", async () => {
  const server = application();
  const url = await listen(server);
  try {
    const body = { buttonName: "show-notification", extensionPoint: "global.application.menu" };
    assert.equal((await click(url, body, null)).status, 401);
    assert.equal((await click(url, body, token("invalid-test-secret"))).status, 401);
    const auth = token();
    assert.equal((await click(url, body, auth)).status, 200);
    assert.equal((await click(url, body, auth)).status, 401);
    for (const [buttonName, expected] of [
      ["show-notification", { action: "showNotification", params: { text: "Кнопка нажата в глобальном меню решений" } }],
      ["navigate-to", { action: "navigateTo", params: { url: "https://www.moysklad.ru/" } }],
      ["show-popup", { action: "showPopup", params: { popupName: "some-popup", popupParameters: { paramStr: "Hello", paramInt: 777 } } }]
    ] as const) {
      const response = await click(url, { buttonName, extensionPoint: "global.application.menu" });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), expected);
    }
    assert.deepEqual(await (await click(url, {
      buttonName: "show-notification", extensionPoint: "global.application.menu", objectId: "object-1", selected: [{ id: "object-1" }]
    })).json(), { action: "showNotification", params: { text: "Кнопка нажата в глобальном меню решений" } });
    assert.deepEqual(await (await click(url, { buttonName: "global-async", extensionPoint: "customerorder", objectId: "object-1" })).json(), {});
    assert.deepEqual(await (await click(url, { buttonName: "show-popup", extensionPoint: "customerorder" })).json(), {});
    assert.deepEqual(await (await click(url, { buttonName: "navigate-to", objectId: "object-1" })).json(), {
      action: "navigateTo", params: { url: "https://api.whatsapp.com/send/?phone=%2B79127775533" }
    });
    assert.equal((await (await click(url, { buttonName: "show-popup", objectId: "object-1" })).json()).action, "showPopup");
    assert.equal((await (await click(url, { buttonName: "show-notification", selected: [{ id: "object-1" }] })).json()).action, "showNotification");
  } finally {
    await close(server);
  }
});

test("async отвечает до завершения и отправляет тот же UUID через Vendor API", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const complete = t.mock.method(vendorApi(), "completeButtonProcess");
  const calls: object[] = [];
  const api = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    jwt.verify((req.headers.authorization ?? "").slice(7), secret, { algorithms: ["HS256"] });
    const body = JSON.parse(Buffer.concat(chunks).toString());
    calls.push(body);
    assert.equal(req.method, "POST");
    assert.equal(req.url, "/apps/app-1/button/complete");
    res.end();
    api.emit("completed", body);
  });
  const oldUrl = config.moyskladVendorApiEndpointUrl;
  config.moyskladVendorApiEndpointUrl = await listen(api);
  const server = application();
  const url = await listen(server);
  try {
    const body = { buttonName: "global-async", extensionPoint: "global.application.menu" };
    assert.equal((await click(url, body, null)).status, 401);
    assert.equal((await click(url, body, token("invalid-test-secret"))).status, 401);
    assert.equal(calls.length, 0);
    const auth = token();
    const response = await click(url, body, auth);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.async, true);
    assert.equal(data.action, "showNotification");
    assert.match(data.params.asyncProcessId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(calls.length, 0);
    assert.equal((await click(url, body, auth)).status, 401);
    t.mock.timers.tick(14_999);
    assert.equal(complete.mock.callCount(), 0);
    const completion = once(api, "completed", { signal: AbortSignal.timeout(5_000) });
    t.mock.timers.tick(1);
    assert.equal(complete.mock.callCount(), 1);
    const [completed] = await completion;
    assert.deepEqual(completed, {
      asyncProcessId: data.params.asyncProcessId,
      notification: { text: "Фоновая операция из глобального меню решений завершена" }
    });
  } finally {
    config.moyskladVendorApiEndpointUrl = oldUrl;
    await close(server);
    await close(api);
  }
});

test("Vendor API возвращает 429 без повторной отправки завершения", async () => {
  let calls = 0;
  const api = http.createServer((req, res) => {
    calls++;
    req.resume();
    res.writeHead(429, { "X-Lognex-Retry-After": "5000" });
    res.end();
  });
  const oldUrl = config.moyskladVendorApiEndpointUrl;
  config.moyskladVendorApiEndpointUrl = await listen(api);
  config.secretKey = secret;
  try {
    const result = await vendorApi().completeButtonProcess("app-1", randomUUID(), "Готово");
    assert.equal(result.failure?.status, 429);
    assert.equal(calls, 1);
  } finally {
    config.moyskladVendorApiEndpointUrl = oldUrl;
    await close(api);
  }
});
