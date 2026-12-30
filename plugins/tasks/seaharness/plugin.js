const DEFAULT_BROKER_URL = "http://127.0.0.1:18787";

const CREDENTIAL_ERROR_CODES = ["organization_required", "organization_invalid", "organization_not_found", "session_not_found"];

export const meta = {
  apiVersion: 1,
  key: "seaharness",
  name: { en: "SeaHarness", zh: "SeaHarness" },
  version: "1.0.0",
  author: { name: "afeng" },
  description: { en: "SeaWork multi-protocol gateway", zh: "SeaWork 多协议网关" },
  baseUrl: "https://api-gateway.seaharness.ai",
  allowedHosts: ["127.0.0.1:18787", "host.docker.internal:18787"],
  channelConfig: {
    type: "object",
    properties: {
      brokerUrl: {
        type: "string",
        format: "url",
        title: { en: "Token broker URL", zh: "令牌代理地址" },
        default: DEFAULT_BROKER_URL,
      },
      brokerToken: {
        type: "string",
        title: { en: "Token broker token", zh: "令牌代理令牌" },
      },
    },
  },
  keyHint: { en: "Click Login; the key is maintained by the token broker", zh: "点击登录；密钥由令牌代理自动维护" },
  relay: [
    { incoming_path: "/v1/messages", upstream_path: "/v1/runtime/llm/v1/messages", pass_through_body_enabled: true },
    { incoming_path: "/v1/messages/count_tokens", upstream_path: "/v1/runtime/llm/v1/messages/count_tokens", pass_through_body_enabled: true },
    { incoming_path: "/v1/responses", upstream_path: "/v1/runtime/llm/v1/responses", pass_through_body_enabled: true },
    { incoming_path: "/v1/responses/compact", upstream_path: "/v1/runtime/llm/v1/responses/compact", pass_through_body_enabled: true },
    { incoming_path: "/v1/chat/completions", upstream_path: "/v1/runtime/llm/v1/responses", converter: "openai_chat_completions_to_openai_responses" },
    { incoming_path: "/v1beta/models/{model}:generateContent", upstream_path: "/v1/runtime/llm/v1/responses", converter: "gemini_generate_content_to_openai_responses" },
    { incoming_path: "/v1/models", upstream_path: "/v1/runtime/models?limit=100", converter: "plugin" },
  ],
};

function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function objectValue(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string") return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch (_error) {
    return null;
  }
}

function unixSeconds(value) {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isInteger(number) && number > 0 ? number : 0;
}

function brokerURL(ctx, force) {
  const configured = ctx && ctx.config ? text(ctx.config.brokerUrl) : "";
  const base = (configured || DEFAULT_BROKER_URL).replace(/\/+$/, "");
  return base + "/credential" + (force ? "?force=1" : "");
}

function brokerHeaders(ctx) {
  const token = ctx && ctx.config && typeof ctx.config.brokerToken === "string" ? ctx.config.brokerToken : "";
  return token ? { "X-Broker-Token": token } : {};
}

function fetchCredential(ctx, force) {
  return utils.fetch({ url: brokerURL(ctx, force), headers: brokerHeaders(ctx) });
}

// A JWT payload, or null when the token is not a three-part JWT with a JSON
// payload. The signature is not verified: the gateway trusts the broker, and
// a manually pasted token is only checked for shape and expiry before the
// upstream verifies it.
function jwtPayload(token) {
  const parts = text(token).split(".");
  if (parts.length !== 3) return null;
  try {
    return objectValue(utils.base64URLDecode(parts[1]));
  } catch (_error) {
    return null;
  }
}

function brokerCredential(body) {
  const accessToken = text(body.access_token);
  const organizationId = text(body.organization_id);
  if (!organizationId) throw new Error("Token broker returned no organization");
  if (!accessToken) return null;
  const accountId = text(body.account_id);
  const applicationId = text(body.application_id);
  const claims = jwtPayload(accessToken);
  const expiresAt = unixSeconds(body.expires_at) || (claims ? unixSeconds(claims.exp) : 0);
  const label = text(body.label) || accountId;
  const data = {};
  if (accountId) data.account_id = accountId;
  if (applicationId) data.application_id = applicationId;
  return {
    credential: data,
    headers: { Authorization: "Bearer " + accessToken, "x-organization-id": organizationId },
    expiresAt: expiresAt,
    accountId: accountId,
    label: label,
  };
}

function brokerError(response) {
  const body = objectValue(response.body);
  return body ? text(body.error) : "";
}

function brokerStatusError(response) {
  const code = brokerError(response);
  return new Error("Token broker returned HTTP " + response.status + (code ? " (" + code + ")" : ""));
}

function doneStep(credential) {
  const step = {
    type: "done",
    credential: credential.credential,
    headers: credential.headers,
    expiresAt: credential.expiresAt,
    accountId: credential.accountId,
  };
  if (credential.label) step.label = credential.label;
  return step;
}

function fieldsStep() {
  return {
    type: "fields",
    fields: [
      {
        name: "accessToken",
        label: { en: "Access token", zh: "访问令牌" },
        type: "password",
        required: true,
        description: { en: "The SeaWork JWT from your browser session", zh: "浏览器会话中的 SeaWork JWT" },
      },
      {
        name: "organizationId",
        label: { en: "Organization ID", zh: "组织 ID" },
        type: "text",
        required: true,
      },
    ],
  };
}

function manualLogin(fields) {
  const accessToken = text(fields.accessToken);
  const organizationId = text(fields.organizationId);
  if (!accessToken) throw new Error("accessToken is required");
  if (!organizationId) throw new Error("organizationId is required");
  const claims = jwtPayload(accessToken);
  if (!claims) throw new Error("accessToken is not a valid JWT");
  const expiresAt = unixSeconds(claims.exp);
  if (!expiresAt) throw new Error("accessToken has no valid expiry");
  if (expiresAt <= utils.unixNow()) throw new Error("accessToken is expired");
  const accountId = text(claims.sub);
  if (!accountId) throw new Error("accessToken has no subject");
  const applicationId = text(claims.application_id);
  if (!applicationId) throw new Error("accessToken has no application_id");
  const label = text(claims.email) || accountId;
  return doneStep({
    credential: { account_id: accountId, application_id: applicationId },
    headers: { Authorization: "Bearer " + accessToken, "x-organization-id": organizationId },
    expiresAt: expiresAt,
    accountId: accountId,
    label: label,
  });
}

export function login(ctx, input) {
  const fields = input && input.fields;
  if (fields && typeof fields === "object") return manualLogin(fields);
  let response;
  try {
    response = fetchCredential(ctx, false);
  } catch (_error) {
    return fieldsStep();
  }
  if (response.status === 401) {
    if (brokerError(response) === "unauthorized") throw new Error("Token broker rejected the broker token");
    return fieldsStep();
  }
  if (response.status !== 200) throw brokerStatusError(response);
  const body = objectValue(response.body);
  if (!body) throw new Error("Token broker returned an invalid response");
  const credential = brokerCredential(body);
  if (!credential) return fieldsStep();
  return doneStep(credential);
}

export function refresh(ctx) {
  const response = fetchCredential(ctx, true);
  if (response.status === 401) {
    if (brokerError(response) === "needs_login") return { relogin: true };
    throw new Error("Token broker rejected the broker token");
  }
  if (response.status !== 200) throw brokerStatusError(response);
  const body = objectValue(response.body);
  if (!body) throw new Error("Token broker returned an invalid response");
  const credential = brokerCredential(body);
  if (!credential) return { relogin: true };
  const result = {
    credential: credential.credential,
    headers: credential.headers,
    expiresAt: credential.expiresAt,
    accountId: credential.accountId,
  };
  if (credential.label) result.label = credential.label;
  return result;
}

// The host sets this to "<scheme>://<authority><path>"; the plugin runtime has
// no URL constructor, so the pathname is cut out by hand.
function urlPath(url) {
  const target = text(url);
  const scheme = target.indexOf("://");
  const authority = scheme >= 0 ? scheme + 3 : 0;
  const start = target.indexOf("/", authority);
  if (start < 0) return "/";
  const end = target.slice(start).search(/[?#]/);
  return end < 0 ? target.slice(start) : target.slice(start, start + end);
}

function harnessID(path) {
  if (path.indexOf("/llm/v1/messages") >= 0) return "claude";
  if (path.indexOf("/llm/v1/responses") >= 0) return "codex";
  if (path.indexOf("/llm/v1/chat/completions") >= 0) return "dsh";
  return "";
}

export function signRequest(ctx, request) {
  const headers = { "Idempotency-Key": utils.uuid() };
  const harness = harnessID(urlPath(request.url));
  if (harness) headers["x-harness-id"] = harness;
  return { headers: headers };
}

function responseErrorCode(body) {
  const direct = text(body.code);
  if (direct) return direct;
  const error = body.error;
  return error && typeof error === "object" && !Array.isArray(error) ? text(error.code) : "";
}

export function credentialRejected(ctx, response) {
  if (response.status !== 403 && response.status !== 440) return false;
  const body = objectValue(response.body);
  return Boolean(body && CREDENTIAL_ERROR_CODES.indexOf(responseErrorCode(body)) >= 0);
}

export function convertResponse(ctx, response) {
  const page = objectValue(response.body);
  if (!page || !Array.isArray(page.items)) throw new Error("SeaHarness model catalog is invalid");
  const state = ctx.state && typeof ctx.state === "object" ? ctx.state : null;
  const ids = state && Array.isArray(state.ids) ? state.ids.filter(function (id) { return typeof id === "string"; }) : [];
  for (const item of page.items) {
    if (!item || typeof item !== "object" || item.category !== "llm") continue;
    const id = text(item.key);
    if (id && ids.indexOf(id) < 0) ids.push(id);
  }
  const cursor = text(page.next_cursor);
  if (cursor) {
    return {
      next: { method: "GET", path: "/v1/runtime/models?limit=100&cursor=" + encodeURIComponent(cursor) },
      state: { ids: ids },
    };
  }
  return { body: { object: "list", data: ids.map(function (id) { return { id: id, object: "model" }; }) } };
}
