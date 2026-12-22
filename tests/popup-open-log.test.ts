import assert from "node:assert/strict";
import { test } from "node:test";
import type { WidgetMessage } from "@moysklad/js-widget-sdk";
import { createOpenPopupLog } from "../src/features/entry/popup/client/open-popup-log";

function popupMessage(messageId: number): WidgetMessage {
  return { name: "OpenPopup", messageId, popupName: "some-popup", popupParameters: { paramStr: "Hello", paramInt: 777 } };
}

test("OpenPopup до готовности React-лога сохраняется; следующие события пишутся сразу и в том же порядке", () => {
  const openPopupLog = createOpenPopupLog();
  const entries: Array<{ label: string; payload: WidgetMessage }> = [];
  const messages = [popupMessage(1), popupMessage(2), popupMessage(3)];

  openPopupLog.handleOpenPopup(messages[0]);
  openPopupLog.handleOpenPopup(messages[1]);
  openPopupLog.connect((label, payload) => entries.push({ label, payload }));
  assert.deepEqual(entries, messages.slice(0, 2).map(payload => ({ label: "Event: OpenPopup", payload })));

  openPopupLog.handleOpenPopup(messages[2]);
  assert.deepEqual(entries, messages.map(payload => ({ label: "Event: OpenPopup", payload })));
});

test("отключённый лог не вызывается, а повторное подключение получает только ещё не записанные события", () => {
  const openPopupLog = createOpenPopupLog();
  const entries: WidgetMessage[] = [];
  const log = (_label: string, message: WidgetMessage) => entries.push(message);
  const first = popupMessage(1);
  const second = popupMessage(2);

  openPopupLog.handleOpenPopup(first);
  const disconnect = openPopupLog.connect(log);
  disconnect();
  openPopupLog.handleOpenPopup(second);
  assert.deepEqual(entries, [first]);

  openPopupLog.connect(log)();
  openPopupLog.connect(log);
  assert.deepEqual(entries, [first, second]);
});
