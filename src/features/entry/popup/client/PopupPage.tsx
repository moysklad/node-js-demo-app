import { useEffect, useState } from "react";
import { BentoBlock } from "@moysklad/uikit/components/BentoBlock";
import { Tabs, type TabSelectedValue } from "@moysklad/uikit/components/Tabs";
import { VStack } from "@moysklad/uikit/components/VStack";
import { LogPanel } from "../../ui/LogPanel";
import { useLog } from "../../ui/log";
import { sdk } from "../../ui/sdk";
import { ClosePopupSection, DialogSection, GoodFolderSection, NavigationSection } from "../../ui/sdk-actions";
import type { createOpenPopupLog } from "./open-popup-log";

type Props = { openPopupLog: ReturnType<typeof createOpenPopupLog> };

/** Попап, который МойСклад открывает по showPopup() из виджета или iframe. Серверных данных у него нет. */
export function PopupPage({ openPopupLog }: Props) {
  const { entries, log } = useLog();
  const [tab, setTab] = useState<TabSelectedValue>("good-folder");

  useEffect(() => {
    log("SDK initialized", { debug: true });
    const disconnectOpenPopupLog = openPopupLog.connect(log);
    const unsubscribe = (["Open", "Change", "Save"] as const).map((name) =>
      sdk.on(name, (message) => log(`Event: ${name}`, message))
    );

    return () => {
      disconnectOpenPopupLog();
      unsubscribe.forEach((off) => off());
    };
  }, [log, openPopupLog]);

  return (
    <main className="page">
      <BentoBlock as="section">
        <VStack size="s16">
          <Tabs value={tab} onChange={setTab} aria-label="Методы SDK">
            <Tabs.Item value="good-folder">Выбор группы товаров</Tabs.Item>
            <Tabs.Item value="navigation">Навигация</Tabs.Item>
            <Tabs.Item value="dialogs">Диалог</Tabs.Item>
            <Tabs.Item value="popups">Закрытие</Tabs.Item>
          </Tabs>
          {tab === "good-folder" && <GoodFolderSection log={log} />}
          {tab === "navigation" && <NavigationSection log={log} />}
          {tab === "dialogs" && <DialogSection log={log} />}
          {tab === "popups" && <ClosePopupSection log={log} />}
        </VStack>
      </BentoBlock>
      <BentoBlock as="section">
        <LogPanel entries={entries} />
      </BentoBlock>
    </main>
  );
}
