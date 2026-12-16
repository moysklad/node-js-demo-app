import { describeError } from "../../ui/log";
import type { WidgetUserContext } from "../page-data";

export const DEFAULT_REQUEST_TIMEOUT_MS = 5_000;

const USER_CONTEXT_UNAVAILABLE = "Контекст пользователя недоступен";
const OBJECT_LOAD_ERROR = "Не удалось загрузить объект";

export type OpenMessage = {
  messageId?: number;
  objectId?: unknown;
  [key: string]: unknown;
};

export type WidgetOpenFlowDeps = {
  getObjectUrl: string;
  requestUserContextToken: (options?: { timeoutMs?: number }) => Promise<string>;
  openFeedback: (openMessageId?: number) => unknown;
  onUserLabel: (label: string) => void;
  onObjectText: (text: string) => void;
  log: (label: string, payload?: unknown) => void;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export type WidgetOpenFlow = {
  handleOpen: (message: OpenMessage | null | undefined) => Promise<void>;
  dispose: () => void;
};

/**
 * Управляет подготовкой виджета при событии Open:
 * - контекст пользователя запрашивается один раз на iframe и переиспользуется между Open;
 * - при 401 от getObjectUrl контекст обновляется и загрузка объекта повторяется один раз;
 * - на каждый актуальный Open в конце подготовки (успех, ошибка или таймаут) отправляется OpenFeedback.
 */
export function createWidgetOpenFlow(deps: WidgetOpenFlowDeps): WidgetOpenFlow {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = deps.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;

  let disposed = false;
  let contextNonce: string | null = null;
  let contextRequest: Promise<string | null> | null = null;
  let activeOpenSeq = 0;

  function postJson(url: string, body: string): Promise<Response> {
    return fetchImpl(url, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body,
      signal: AbortSignal.timeout(timeoutMs)
    });
  }

  function failUserContext(label: string, payload: unknown): null {
    if (!disposed) {
      deps.log(label, payload);
      deps.onUserLabel(USER_CONTEXT_UNAVAILABLE);
    }
    return null;
  }

  async function requestUserContext(): Promise<string | null> {
    let token: string | null = null;

    try {
      token = await deps.requestUserContextToken({ timeoutMs });
    } catch (error) {
      return failUserContext("requestUserContextToken error", describeError(error));
    }

    const body = JSON.stringify({ token });
    token = null;

    try {
      const response = await postJson("/entry/user-context", body);
      const payload = (await response.json().catch(() => null)) as (WidgetUserContext & { code?: string }) | null;

      if (disposed) {
        return null;
      }

      if (!response.ok || !payload?.user || !payload?.contextNonce) {
        return failUserContext("user context exchange failed", { status: response.status, code: payload?.code });
      }

      contextNonce = payload.contextNonce;
      deps.onUserLabel(`${payload.user.userUid} (${payload.user.role})`);
      deps.log("user context ready", payload.user);
      return contextNonce;
    } catch (error) {
      return failUserContext("user context exchange error", describeError(error));
    }
  }

  function ensureUserContext(staleNonce?: string): Promise<string | null> {
    if (staleNonce !== undefined && contextNonce === staleNonce) {
      contextNonce = null;
    }

    if (contextNonce !== null) {
      return Promise.resolve(contextNonce);
    }

    if (!contextRequest) {
      contextRequest = requestUserContext().finally(() => {
        contextRequest = null;
      });
    }

    return contextRequest;
  }

  async function loadObject(objectId: string, initialNonce: string): Promise<string | null> {
    let usedNonce = initialNonce;
    let response = await postJson(deps.getObjectUrl, JSON.stringify({ contextNonce: usedNonce, objectId }));

    if (response.status === 401) {
      void response.body?.cancel?.().catch(() => undefined);
      if (!disposed) {
        deps.log("object fetch unauthorized, refreshing user context", { status: 401 });
      }

      const refreshedNonce = await ensureUserContext(usedNonce);
      if (refreshedNonce === null) {
        return null;
      }

      usedNonce = refreshedNonce;
      response = await postJson(deps.getObjectUrl, JSON.stringify({ contextNonce: usedNonce, objectId }));
    }

    const text = await response.text();

    if (!response.ok) {
      if (response.status === 401 && contextNonce === usedNonce) {
        contextNonce = null;
      }
      throw new Error(`HTTP ${response.status}: ${text}`);
    }

    return text;
  }

  async function handleOpen(message: OpenMessage | null | undefined): Promise<void> {
    if (disposed) {
      return;
    }

    deps.log("Event: Open", message);

    const openSeq = ++activeOpenSeq;
    const isCurrentOpen = () => !disposed && activeOpenSeq === openSeq;
    const objectId = message?.objectId == null ? "" : String(message.objectId).trim();
    const fallbackObject = objectId === "" ? "—" : OBJECT_LOAD_ERROR;

    try {
      const nonce = await ensureUserContext();
      if (!isCurrentOpen()) {
        return;
      }

      if (nonce === null) {
        deps.onObjectText(fallbackObject);
        return;
      }

      if (objectId === "") {
        deps.onObjectText("—");
        deps.log("object fetch skipped", { reason: "missing objectId" });
        return;
      }

      const text = await loadObject(objectId, nonce);
      if (isCurrentOpen()) {
        deps.onObjectText(text ?? OBJECT_LOAD_ERROR);
      }
    } catch (error) {
      if (!isCurrentOpen()) {
        return;
      }

      deps.log("object fetch error", describeError(error));
      deps.onObjectText(fallbackObject);
    } finally {
      if (isCurrentOpen()) {
        deps.log("openFeedback sent", deps.openFeedback(message?.messageId));
      }
    }
  }

  function dispose(): void {
    disposed = true;
    activeOpenSeq++;
  }

  return { handleOpen, dispose };
}
