import { useEffect, useRef, useState } from "react";
import { BentoBlock } from "@moysklad/uikit/components/BentoBlock";
import { Button, ButtonVariants } from "@moysklad/uikit/components/Button";
import { Help } from "@moysklad/uikit/components/Help";
import { HStack } from "@moysklad/uikit/components/HStack";
import { Text } from "@moysklad/uikit/components/Text";
import { Textfield } from "@moysklad/uikit/components/Textfield";
import { VStack } from "@moysklad/uikit/components/VStack";
import { LogPanel } from "../../ui/LogPanel";
import { describeError, parseMaybeJson, useLog } from "../../ui/log";
import { sdk } from "../../ui/sdk";
import { DialogSection, GoodFolderSection, NavigationSection, PopupSection } from "../../ui/sdk-actions";
import type { WidgetPageData } from "../page-data";
import { diffState, formatDiffs } from "./object-state-diff";
import { createWidgetOpenFlow } from "./open-flow";

/** Виджет в карточке документа: показывает события SDK и дает вызвать его методы. */
export function WidgetPage({ data }: { data: WidgetPageData }) {
  const { entries, log } = useLog();
  const [object, setObject] = useState("—");
  const [userLabel, setUserLabel] = useState("Получаем контекст пользователя…");
  const objectState = useRef<Record<string, unknown>>({});

  useEffect(() => {
    log("SDK initialized", { debug: true });

    const openFlow = createWidgetOpenFlow({
      getObjectUrl: data.getObjectUrl,
      requestUserContextToken: (options) => sdk.requestUserContextToken(options),
      openFeedback: (messageId) => sdk.openFeedback(messageId),
      onUserLabel: setUserLabel,
      onObjectText: setObject,
      log
    });

    function onChange(message: any): void {
      log("Event: Change", message);

      const nextState = (message?.objectState ?? {}) as Record<string, unknown>;
      const diffs = diffState(objectState.current, nextState);
      log("Event: Change (diff)", formatDiffs(diffs));
      objectState.current = nextState;

      const { valid, message: validationMessage } = validateObjectState(nextState, diffs);
      log("validationFeedback sent", sdk.validationFeedback(valid, validationMessage, message?.messageId));
    }

    // Open (и иногда Change) приходят до этого эффекта — SDK доигрывает их позднему подписчику (см. ui/sdk.ts).
    // Open запускает подготовку (контекст + загрузка объекта) и шлет OpenFeedback в конце; Change отвечает сразу.
    const unsubscribe = [
      sdk.onOpen((message) => {
        objectState.current = {};
        void openFlow.handleOpen(message);
      }),
      sdk.onChange(onChange),
      sdk.onOpenPopup((message) => log("Event: OpenPopup", message)),
      sdk.onSave((message) => log("Event: Save", message))
    ];

    return () => {
      openFlow.dispose();
      unsubscribe.forEach((off) => off());
    };
  }, [data.getObjectUrl, log]);

  return (
    <main className="page page--widget">
      <BentoBlock as="section">
        <VStack size="s20">
          <VStack size="s8">
            <HStack size="s4">
              <Text.H3>Текущий пользователь</Text.H3>
              <Help popup="Информацию о текущем пользователе виджет может получить на своем бэкенде через Vendor API" />
            </HStack>
            <Text.Body>{userLabel}</Text.Body>
          </VStack>

          <VStack size="s8">
            <HStack size="s4">
              <Text.H3>Открытый объект</Text.H3>
              <Help popup="Используя objectId, переданный в сообщении Open, можем получить через JSON API открытую пользователем сущность/документ" />
            </HStack>
            <pre className="log">{object}</pre>
          </VStack>

          <GoodFolderSection log={log} />
          <NavigationSection log={log} />
          <DialogSection log={log} />
          <DirtyStateSection log={log} />
          <ValidationSection log={log} />
          <UpdateSection log={log} />
          <PopupSection log={log} />
        </VStack>
      </BentoBlock>
      <BentoBlock as="section">
        <LogPanel entries={entries} />
      </BentoBlock>
    </main>
  );
}

type Log = (label: string, payload?: unknown) => void;

function validateObjectState(
  _nextState: Record<string, unknown>,
  _diffs: Map<string, unknown>
): { valid: boolean; message: string } {
  // TODO: добавьте проверку состояния/изменений документа под бизнес-логику решения.
  // При valid: false message обязателен (до 100 символов) — его хост покажет пользователю при сохранении.
  // Пример:
  // if (typeof _nextState.description === "string" && _nextState.description.trim() === "") {
  //   return { valid: false, message: "Заполните комментарий к документу" };
  // }
  return { valid: true, message: "" };
}

function DirtyStateSection({ log }: { log: Log }) {
  return (
    <VStack size="s8">
      <Text.H3>dirty-state</Text.H3>
      <HStack size="s8">
        <Button variant={ButtonVariants.SECONDARY} onClick={() => log("setDirty sent", sdk.setDirty())}>
          Установить
        </Button>
        <Button variant={ButtonVariants.SECONDARY} onClick={() => log("clearDirty sent", sdk.clearDirty())}>
          Очистить
        </Button>
      </HStack>
    </VStack>
  );
}

function ValidationSection({ log }: { log: Log }) {
  const [payloadText, setPayloadText] = useState(
    '{ "name": "ValidationFeedback", "correlationId": 1, "messageId": 1, "valid": false, "message": "Нужно больше печенья" }'
  );

  function send(): void {
    const payload = parseMaybeJson(payloadText) as Record<string, unknown> | string | undefined;
    const fields = payload && typeof payload === "object" ? payload : {};
    const valid = fields.valid !== undefined ? Boolean(fields.valid) : false;
    const message = fields.message !== undefined ? String(fields.message) : undefined;
    const correlationId = fields.correlationId ?? fields.changeMessageId;

    log("validationFeedback sent", sdk.validationFeedback(valid, message, correlationId as any));
  }

  return (
    <VStack size="s8">
      <Text.H3>validation-feedback</Text.H3>
      <Textfield
        name="validationPayload"
        label="Параметры валидации (JSON или text)"
        value={payloadText}
        onChange={(e) => setPayloadText(e.target.value)}
      />
      <div>
        <Button variant={ButtonVariants.SECONDARY} onClick={send}>
          Подтвердить
        </Button>
      </div>
    </VStack>
  );
}

function UpdateSection({ log }: { log: Log }) {
  const [payloadText, setPayloadText] = useState('{ "name": "1" }');

  async function update(): Promise<void> {
    try {
      log("update response", await sdk.update(parseMaybeJson(payloadText) as any));
    } catch (error) {
      log("update error", describeError(error));
    }
  }

  return (
    <VStack size="s8">
      <Text.H3>update-provider</Text.H3>
      <Textfield name="updatePayload" label="Параметры обновления (JSON or text)" value={payloadText} onChange={(e) => setPayloadText(e.target.value)} />
      <div>
        <Button variant={ButtonVariants.SECONDARY} onClick={update}>
          Обновить
        </Button>
      </div>
    </VStack>
  );
}
