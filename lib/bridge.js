// Same-origin HTTP bridge between the DSH browser client module and the
// Node host plugin. DSH's connection service supplies request admission.

export const BRIDGE_PREFIX = "/api/dsh-or-console";
const MAX_JSON_BODY_BYTES = 64 * 1024;

function writeJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
  });
  res.end(payload);
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    size += buffer.length;
    if (size > MAX_JSON_BODY_BYTES) return undefined;
    chunks.push(buffer);
  }
  try {
    const text = Buffer.concat(chunks).toString("utf8").trim();
    return text ? JSON.parse(text) : {};
  } catch {
    return undefined;
  }
}

export function bridgeAuthRejection(request, connection) {
  if (!connection) return 503;
  try {
    if (typeof connection.admit === "function") {
      const admission = connection.admit(request);
      if (admission && typeof admission === "object" && "rejection" in admission) return admission.rejection;
      if (admission && typeof admission === "object" && "peer" in admission) return undefined;
      return 503;
    }
    if (typeof connection.requestRejection === "function") {
      return connection.requestRejection(request) ?? undefined;
    }
  } catch {
    return 503;
  }
  return 503;
}

export function isSameOriginRequest(request) {
  const host = request.headers?.host;
  if (typeof host !== "string" || !host) return false;
  if (request.headers["sec-fetch-site"] === "cross-site") return false;
  const origin = request.headers.origin;
  if (origin !== undefined) {
    try {
      if (new URL(origin).host !== host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

export function createBridgeRoutes({ handlers, getConnection, logger = null }) {
  const route = (name, path) => ({
    kind: "exact",
    path: `${BRIDGE_PREFIX}${path}`,
    handler: async (req, res) => {
      const rejection = bridgeAuthRejection(req, getConnection());
      if (rejection !== undefined) {
        writeJson(res, rejection === 401 || rejection === 403 ? rejection : 503, {
          ok: false,
          error: rejection === 401 || rejection === 403 ? "host authentication required" : "bridge admission unavailable",
        });
        return;
      }
      if (!isSameOriginRequest(req)) {
        writeJson(res, 403, { ok: false, error: "requests must come from the same origin" });
        return;
      }
      if (req.method !== "POST") {
        writeJson(res, 405, { ok: false, error: "method not allowed" });
        return;
      }
      let body;
      try {
        body = await readJsonBody(req);
      } catch {
        body = undefined;
      }
      if (body === undefined || body === null || typeof body !== "object" || Array.isArray(body)) {
        writeJson(res, 400, { ok: false, error: "invalid JSON body" });
        return;
      }
      try {
        writeJson(res, 200, await handlers[name](body));
      } catch (error) {
        logger?.warn?.(`dsh-or-console: bridge ${path} failed: ${error?.message ?? error}`);
        writeJson(res, 200, { ok: false, error: String(error?.message ?? error) });
      }
    },
  });
  return [
    route("state", "/state"),
    route("config", "/config"),
    route("simulate", "/simulate"),
    route("apply", "/apply"),
    route("key", "/key"),
    route("openDesktop", "/open-desktop"),
  ];
}
