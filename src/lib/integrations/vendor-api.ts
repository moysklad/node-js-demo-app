import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import type { IncomingHttpHeaders } from "node:http";
import { config } from "../config/config";
import { makeHttpRequest, makeHttpRequestDetailed, type HttpResult } from "../http/http-client";
import { logMessage } from "../observability/logger";
import { JwtReplay } from "../security/jwt-replay-repository";
import type {
  UserContextExchangeResult,
  UserContextRole,
  VendorApiContextResponse,
  VendorApiStatusResponse,
  VendorApiUserContext
} from "../domain/types";

export function buildVendorApiJwt(): string {
  const now = Math.floor(Date.now() / 1000);

  return jwt.sign(
    {
      sub: config.appUid,
      iat: now,
      exp: now + 300,
      jti: crypto.randomBytes(32).toString("hex")
    },
    config.secretKey,
    { algorithm: "HS256" }
  );
}

export async function authTokenIsValid(headers: IncomingHttpHeaders): Promise<boolean> {
  const rawAuth = headers.authorization;
  const auth = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;

  if (!auth) {
    logMessage("WARN", "Authorization header not set");
    return false;
  }

  const bearer = "Bearer ";

  if (!auth.startsWith(bearer)) {
    logMessage("WARN", "Invalid Authorization header format");
    return false;
  }

  const jwtToken = auth.slice(bearer.length);
  const secretKey = config.secretKey;

  if (!secretKey) {
    logMessage("ERROR", "Secret key is not set in config");
    return false;
  }

  try {
    const decoded = jwt.verify(jwtToken, secretKey, { algorithms: ["HS256"] }) as jwt.JwtPayload;

    if (!decoded.jti) {
      logMessage("WARN", "JTI is not set");
      return false;
    }

    if (decoded.exp == null) {
      logMessage("WARN", "JWT exp is not set");
      return false;
    }

    if (decoded.iat == null) {
      logMessage("WARN", "JWT iat is not set");
      return false;
    }

    if (!(await JwtReplay.register(String(decoded.jti), decoded.exp))) {
      logMessage("WARN", "JWT replay detected", { jti: String(decoded.jti) });
      return false;
    }

    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logMessage("WARN", message);
    return false;
  }
}

function parseZeusErrorCode(body: unknown): string | null {
  let parsed: { errors?: Array<{ code?: unknown }>; code?: unknown };

  if (typeof body === "string") {
    try {
      parsed = JSON.parse(body) as { errors?: Array<{ code?: unknown }>; code?: unknown };
    } catch {
      return null;
    }
  } else if (body && typeof body === "object") {
    parsed = body as { errors?: Array<{ code?: unknown }>; code?: unknown };
  } else {
    return null;
  }

  if (Array.isArray(parsed.errors) && parsed.errors[0]?.code != null) {
    return String(parsed.errors[0].code);
  }

  return parsed.code == null ? null : String(parsed.code);
}

function parseUserContextRole(value: unknown): UserContextRole {
  if (value === "admin" || value === "cashier" || value === "worker" || value === "individual") {
    return value;
  }

  return "individual";
}

function normalizeUserContext(value: unknown): VendorApiUserContext | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const raw = value as Record<string, unknown>;
  const accountId = typeof raw.accountId === "string" ? raw.accountId.trim() : "";
  const userId = typeof raw.userId === "string" ? raw.userId.trim() : "";
  const userUid = typeof raw.userUid === "string" ? raw.userUid.trim() : "";

  if (accountId === "" || userId === "" || userUid === "") {
    return null;
  }

  return { accountId, userId, userUid, role: parseUserContextRole(raw.role) };
}

export class VendorApi {
  // [feature:global-buttons] завершение фоновой операции.
  async completeButtonProcess(appId: string, processId: string, text: string): Promise<HttpResult<Record<string, never>>> {
    return makeHttpRequestDetailed(
      "POST",
      `${config.moyskladVendorApiEndpointUrl}/apps/${encodeURIComponent(appId)}/button/complete`,
      buildVendorApiJwt(),
      { asyncProcessId: processId, notification: { text } },
      { serviceName: "vendor-api", retryable: false, logBody: false, allowEmptySuccessResponse: true }
    );
  }

  async exchangeUserContext(token: string): Promise<UserContextExchangeResult> {
    const result = await makeHttpRequestDetailed<VendorApiUserContext>(
      "POST",
      `${config.moyskladVendorApiEndpointUrl}/context/user`,
      buildVendorApiJwt(),
      { token },
      { serviceName: "vendor-api", retryable: false, logBody: false }
    );

    if (result.failure) {
      const status =
        result.failure.status != null && result.failure.status >= 400 && result.failure.status <= 599
          ? result.failure.status
          : 502;
      return {
        ok: false,
        status,
        errorCode: parseZeusErrorCode(result.failure.body)
      };
    }

    const context = normalizeUserContext(result.data);
    if (!context) {
      logMessage("WARN", "Vendor API returned an invalid user context response", {
        service: "vendor-api"
      });
      return { ok: false, status: 502, errorCode: null };
    }

    return { ok: true, data: context };
  }

  /** Мобильное окно: хост не поддерживает user-context, контекст берётся по contextKey из URL. */
  async context(contextKey: string): Promise<VendorApiContextResponse | null> {
    return this.request<VendorApiContextResponse>("POST", `/context/${encodeURIComponent(contextKey)}`, {});
  }

  async updateAppStatus(
    appId: string,
    accountId: string,
    status: string
  ): Promise<VendorApiStatusResponse | null> {
    return makeHttpRequest<VendorApiStatusResponse>(
      "PUT",
      `${config.moyskladVendorApiEndpointUrl}/apps/${appId}/${accountId}/status`,
      buildVendorApiJwt(),
      { status },
      {
        serviceName: "vendor-api",
        retryable: true,
        allowEmptySuccessResponse: true
      }
    );
  }

  private async request<T>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    body: unknown = null
  ): Promise<T | null> {
    return makeHttpRequest<T>(
      method,
      `${config.moyskladVendorApiEndpointUrl}${path}`,
      buildVendorApiJwt(),
      body,
      { serviceName: "vendor-api", retryable: method !== "POST" }
    );
  }
}

let vendorApiInstance: VendorApi = new VendorApi();

export function vendorApi(): VendorApi {
  return vendorApiInstance;
}
