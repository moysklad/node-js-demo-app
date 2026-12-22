import type { WidgetMessage } from "@moysklad/js-widget-sdk";

type Log = (label: string, payload: WidgetMessage) => void;

export function createOpenPopupLog() {
  let log: Log | undefined;
  const pending: WidgetMessage[] = [];

  return {
    handleOpenPopup(message: WidgetMessage) {
      if (log) log("Event: OpenPopup", message);
      else pending.push(message);
    },
    connect(logger: Log) {
      log = logger;
      for (const message of pending.splice(0)) logger("Event: OpenPopup", message);

      return () => {
        if (log === logger) log = undefined;
      };
    }
  };
}
