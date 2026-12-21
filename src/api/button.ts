import { randomUUID } from "node:crypto";
import { vendorApi } from "../lib/integrations/vendor-api";
import { logMessage } from "../lib/observability/logger";

export const documentButtonNames = ["show-notification", "navigate-to", "show-popup"] as const;
export const listButtonNames = ["show-notification"] as const;
export const allButtonNames = [...documentButtonNames, "global-async"] as const;

export type ButtonName = (typeof allButtonNames)[number];
export type ListButtonName = (typeof listButtonNames)[number];

export type ButtonUser = {
  role?: string;
};

export type ListButtonObject = {
  id: string;
};

export type ButtonActionResponse =
  | {}
  | {
      action: "showNotification";
      params: {
        text: string;
      };
    }
  | {
      action: "navigateTo";
      params: {
        url: string;
      };
    }
  | {
      action: "showPopup";
      params: {
        popupName: string;
        popupParameters: {
          paramStr: string;
          paramInt: number;
        };
      };
    };

export function processButtonClick(
  buttonName: ButtonName,
  extensionPoint: string,
  objectId?: string,
  user?: ButtonUser
): ButtonActionResponse {
  // [feature:global-buttons] Одни и те же кнопки доступны в документе и глобальном меню.
  const isGlobal = extensionPoint === "global.application.menu";
  if (buttonName === "show-notification") {
    const text = isGlobal
      ? "Кнопка нажата в глобальном меню решений"
      : `Кнопка нажата в '${extensionPoint}' для объекта с ИД '${objectId}' пользователем с ролью ${user?.role ?? ""}`;
    return { action: "showNotification", params: { text } };
  }

  if (buttonName === "navigate-to") {
    const url = isGlobal ? "https://www.moysklad.ru/" : "https://api.whatsapp.com/send/?phone=%2B79127775533";
    return { action: "navigateTo", params: { url } };
  }

  if (buttonName === "show-popup") {
    return {
      action: "showPopup",
      params: {
        popupName: "some-popup",
        popupParameters: { paramStr: "Hello", paramInt: 777 }
      }
    };
  }

  return {};
}

export function processListButtonClick(
  buttonName: ListButtonName,
  extensionPoint: string,
  objects: ListButtonObject[]
): ButtonActionResponse {
  if (buttonName !== "show-notification") {
    return {};
  }

  const items = objects.map((item) => `'${item.id}'`).join(", ");

  return {
    action: "showNotification",
    params: {
      text: `Кнопка нажата в '${extensionPoint}' для объектов ${items}`
    }
  };
}

// [feature:global-buttons] Фоновая операция из глобального меню решений.
export function startAsyncButton(appId: string) {
  const processId = randomUUID();
  setTimeout(async () => {
    try {
      const result = await vendorApi().completeButtonProcess(
        appId, processId, "Фоновая операция из глобального меню решений завершена"
      );
      if (result.failure) {
        logMessage("ERROR", "Global button completion failed", { processId, status: result.failure.status });
      }
    } catch (error) {
      logMessage("ERROR", "Global button job failed", { processId, errorType: error instanceof Error ? error.name : "unknown" });
    }
  }, 15_000).unref();

  return {
    action: "showNotification",
    params: { text: "Фоновая операция запущена", asyncProcessId: processId },
    async: true
  };
}
