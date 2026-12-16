import assert from "node:assert/strict";
import { test } from "node:test";
import { createWidgetOpenFlow } from "../src/features/entry/widget/client/open-flow";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function userContextPayload(nonce: string, uid = "admin@demo", role = "admin") {
  return {
    user: { accountId: "acc-1", userId: "u-1", userUid: uid, role, isAdmin: role === "admin" },
    contextNonce: nonce
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("первый Open загружает контекст и объект и только потом отправляет OpenFeedback; второй Open переиспользует контекст", async () => {
  const events: string[] = [];
  let tokenCalls = 0;
  let userContextCalls = 0;
  const objectRequests: Array<{ contextNonce: string; objectId: string }> = [];

  const flow = createWidgetOpenFlow({
    getObjectUrl: "/utils/get-object?entity=customerorder",
    requestUserContextToken: async () => {
      tokenCalls++;
      events.push("token");
      return "opaque-token-1";
    },
    fetchImpl: (async (input, init) => {
      const url = String(input);
      if (url === "/entry/user-context") {
        userContextCalls++;
        events.push("user-context");
        return jsonResponse(userContextPayload("nonce-1"));
      }
      if (url === "/utils/get-object?entity=customerorder") {
        const body = JSON.parse(String(init?.body)) as { contextNonce: string; objectId: string };
        objectRequests.push(body);
        events.push(`get-object:${body.objectId}`);
        return new Response(`Заказ покупателя ${body.objectId}`, { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch,
    openFeedback: (id) => {
      events.push(`openFeedback:${id}`);
      return { name: "OpenFeedback", correlationId: id };
    },
    onUserLabel: (label) => events.push(`user:${label}`),
    onObjectText: (text) => events.push(`object:${text}`),
    log: () => undefined
  });

  await flow.handleOpen({ name: "Open", messageId: 10, objectId: "order-1" });

  assert.equal(tokenCalls, 1);
  assert.equal(userContextCalls, 1);
  assert.deepEqual(events, [
    "token",
    "user-context",
    "user:admin@demo (admin)",
    "get-object:order-1",
    "object:Заказ покупателя order-1",
    "openFeedback:10"
  ]);

  events.length = 0;
  await flow.handleOpen({ name: "Open", messageId: 20, objectId: "order-2" });

  assert.equal(tokenCalls, 1);
  assert.equal(userContextCalls, 1);
  assert.deepEqual(objectRequests, [
    { contextNonce: "nonce-1", objectId: "order-1" },
    { contextNonce: "nonce-1", objectId: "order-2" }
  ]);
  assert.deepEqual(events, [
    "get-object:order-2",
    "object:Заказ покупателя order-2",
    "openFeedback:20"
  ]);

  flow.dispose();
});

test("Open без objectId все равно поднимает контекст, сбрасывает объект на '—' и отправляет OpenFeedback", async () => {
  const feedbacks: Array<number | undefined> = [];
  const objects: string[] = [];
  const users: string[] = [];
  let objectCalls = 0;

  const flow = createWidgetOpenFlow({
    getObjectUrl: "/utils/get-object?entity=customerorder",
    requestUserContextToken: async () => "opaque-token",
    fetchImpl: (async (input) => {
      if (String(input) === "/entry/user-context") {
        return jsonResponse(userContextPayload("nonce-1"));
      }
      objectCalls++;
      return new Response("unexpected", { status: 200 });
    }) as typeof fetch,
    openFeedback: (id) => {
      feedbacks.push(id);
      return null;
    },
    onUserLabel: (label) => users.push(label),
    onObjectText: (text) => objects.push(text),
    log: () => undefined
  });

  await flow.handleOpen({ name: "Open", messageId: 5 });

  assert.equal(objectCalls, 0);
  assert.deepEqual(users, ["admin@demo (admin)"]);
  assert.deepEqual(objects, ["—"]);
  assert.deepEqual(feedbacks, [5]);

  flow.dispose();
});

test("при 401 от getObjectUrl обновляет контекст и повторяет запрос объекта один раз", async () => {
  let tokenCalls = 0;
  let objectCalls = 0;
  const usedNonces: string[] = [];
  const objects: string[] = [];
  const feedbacks: Array<number | undefined> = [];

  const flow = createWidgetOpenFlow({
    getObjectUrl: "/utils/get-object?entity=customerorder",
    requestUserContextToken: async () => `token-${++tokenCalls}`,
    fetchImpl: (async (input, init) => {
      const url = String(input);
      if (url === "/entry/user-context") {
        return jsonResponse(userContextPayload(`nonce-${tokenCalls}`));
      }
      if (url === "/utils/get-object?entity=customerorder") {
        objectCalls++;
        const body = JSON.parse(String(init?.body)) as { contextNonce: string; objectId: string };
        usedNonces.push(body.contextNonce);
        if (objectCalls === 1) {
          return new Response("Unauthorized", { status: 401 });
        }
        return new Response(`OK ${body.objectId}`, { status: 200 });
      }
      throw new Error(`Unexpected URL: ${url}`);
    }) as typeof fetch,
    openFeedback: (id) => {
      feedbacks.push(id);
      return null;
    },
    onUserLabel: () => undefined,
    onObjectText: (text) => objects.push(text),
    log: () => undefined
  });

  await flow.handleOpen({ name: "Open", messageId: 7, objectId: "order-401" });

  assert.equal(tokenCalls, 2);
  assert.equal(objectCalls, 2);
  assert.deepEqual(usedNonces, ["nonce-1", "nonce-2"]);
  assert.deepEqual(objects, ["OK order-401"]);
  assert.deepEqual(feedbacks, [7]);

  flow.dispose();
});

test("повторный 401 не зацикливается, показывает ошибку и отправляет OpenFeedback", async () => {
  let tokenCalls = 0;
  let objectCalls = 0;
  const objects: string[] = [];
  const feedbacks: Array<number | undefined> = [];

  const flow = createWidgetOpenFlow({
    getObjectUrl: "/utils/get-object?entity=customerorder",
    requestUserContextToken: async () => `token-${++tokenCalls}`,
    fetchImpl: (async (input) => {
      if (String(input) === "/entry/user-context") {
        return jsonResponse(userContextPayload(`nonce-${tokenCalls}`));
      }
      objectCalls++;
      return new Response("Unauthorized", { status: 401 });
    }) as typeof fetch,
    openFeedback: (id) => {
      feedbacks.push(id);
      return null;
    },
    onUserLabel: () => undefined,
    onObjectText: (text) => objects.push(text),
    log: () => undefined
  });

  await flow.handleOpen({ name: "Open", messageId: 11, objectId: "order-bad" });

  assert.equal(tokenCalls, 2);
  assert.equal(objectCalls, 2);
  assert.deepEqual(objects, ["Не удалось загрузить объект"]);
  assert.deepEqual(feedbacks, [11]);

  flow.dispose();
});

test("ошибка контекста не вешает заглушку, а следующий Open повторяет запрос контекста", async () => {
  let tokenCalls = 0;
  const users: string[] = [];
  const objects: string[] = [];
  const feedbacks: Array<number | undefined> = [];

  const flow = createWidgetOpenFlow({
    getObjectUrl: "/utils/get-object?entity=customerorder",
    requestUserContextToken: async () => {
      tokenCalls++;
      if (tokenCalls === 1) {
        throw new Error("token error");
      }
      return "token-2";
    },
    fetchImpl: (async (input) => {
      if (String(input) === "/entry/user-context") {
        return jsonResponse(userContextPayload("nonce-2"));
      }
      return new Response("Заказ 2", { status: 200 });
    }) as typeof fetch,
    openFeedback: (id) => {
      feedbacks.push(id);
      return null;
    },
    onUserLabel: (label) => users.push(label),
    onObjectText: (text) => objects.push(text),
    log: () => undefined
  });

  await flow.handleOpen({ name: "Open", messageId: 1, objectId: "order-1" });
  await flow.handleOpen({ name: "Open", messageId: 2, objectId: "order-2" });

  assert.equal(tokenCalls, 2);
  assert.deepEqual(users, ["Контекст пользователя недоступен", "admin@demo (admin)"]);
  assert.deepEqual(objects, ["Не удалось загрузить объект", "Заказ 2"]);
  assert.deepEqual(feedbacks, [1, 2]);

  flow.dispose();
});

test("повторный Open во время ожидания переиспользует in-flight контекст и отменяет устаревший Open", async () => {
  const tokenDeferred = deferred<string>();
  let tokenCalls = 0;
  const objects: string[] = [];
  const feedbacks: Array<number | undefined> = [];

  const flow = createWidgetOpenFlow({
    getObjectUrl: "/utils/get-object?entity=customerorder",
    requestUserContextToken: async () => {
      tokenCalls++;
      return tokenDeferred.promise;
    },
    fetchImpl: (async (input, init) => {
      if (String(input) === "/entry/user-context") {
        return jsonResponse(userContextPayload("nonce-shared"));
      }
      const body = JSON.parse(String(init?.body)) as { objectId: string };
      return new Response(`Doc ${body.objectId}`, { status: 200 });
    }) as typeof fetch,
    openFeedback: (id) => {
      feedbacks.push(id);
      return null;
    },
    onUserLabel: () => undefined,
    onObjectText: (text) => objects.push(text),
    log: () => undefined
  });

  const first = flow.handleOpen({ name: "Open", messageId: 100, objectId: "old-doc" });
  const second = flow.handleOpen({ name: "Open", messageId: 200, objectId: "new-doc" });

  tokenDeferred.resolve("shared-token");
  await Promise.all([first, second]);

  assert.equal(tokenCalls, 1);
  assert.deepEqual(objects, ["Doc new-doc"]);
  assert.deepEqual(feedbacks, [200]);

  flow.dispose();
});

test("таймаут подготовки прерывает зависший запрос и все равно отправляет OpenFeedback", async () => {
  let aborted = false;
  const objects: string[] = [];
  const feedbacks: Array<number | undefined> = [];

  const flow = createWidgetOpenFlow({
    getObjectUrl: "/utils/get-object?entity=customerorder",
    timeoutMs: 40,
    requestUserContextToken: async () => "token",
    fetchImpl: (async (input, init) => {
      if (String(input) === "/entry/user-context") {
        return jsonResponse(userContextPayload("nonce-1"));
      }
      return await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          aborted = true;
          reject(init.signal?.reason ?? new Error("aborted"));
        });
      });
    }) as typeof fetch,
    openFeedback: (id) => {
      feedbacks.push(id);
      return null;
    },
    onUserLabel: () => undefined,
    onObjectText: (text) => objects.push(text),
    log: () => undefined
  });

  await flow.handleOpen({ name: "Open", messageId: 77, objectId: "slow-doc" });

  assert.equal(aborted, true);
  assert.deepEqual(objects, ["Не удалось загрузить объект"]);
  assert.deepEqual(feedbacks, [77]);

  flow.dispose();
});

test("после dispose завершившийся запрос не обновляет UI и не отправляет OpenFeedback", async () => {
  const fetchStarted = deferred<void>();
  const fetchResponse = deferred<Response>();
  const users: string[] = [];
  const objects: string[] = [];
  const feedbacks: Array<number | undefined> = [];

  const flow = createWidgetOpenFlow({
    getObjectUrl: "/utils/get-object?entity=customerorder",
    requestUserContextToken: async () => "token",
    fetchImpl: (async () => {
      fetchStarted.resolve();
      return await fetchResponse.promise;
    }) as typeof fetch,
    openFeedback: (id) => {
      feedbacks.push(id);
      return null;
    },
    onUserLabel: (label) => users.push(label),
    onObjectText: (text) => objects.push(text),
    log: () => undefined
  });

  const pending = flow.handleOpen({ name: "Open", messageId: 99, objectId: "doc-1" });
  await fetchStarted.promise;
  flow.dispose();
  fetchResponse.resolve(jsonResponse(userContextPayload("nonce-late")));
  await pending;

  assert.deepEqual(users, []);
  assert.deepEqual(objects, []);
  assert.deepEqual(feedbacks, []);
});
