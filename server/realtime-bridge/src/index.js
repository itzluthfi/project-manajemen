const http = require("http");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const PORT = parseInt(process.env.PORT || "3457", 10);
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || "";
const CORS_ORIGIN = process.env.CORS_ORIGIN || "*";
const HEARTBEAT_INTERVAL_MS = 25000;
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

const sseClients = new Map();
const wsClients = new Set();

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", CORS_ORIGIN);
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-Vikunja-Signature, X-Webhook-Secret"
  );
}

function sendJson(res, statusCode, payload) {
  setCorsHeaders(res);
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function verifyWebhookAuth(req, rawBody) {
  if (!WEBHOOK_SECRET) return true;

  const headerSecret = req.headers["x-webhook-secret"];
  if (typeof headerSecret === "string" && headerSecret.length > 0) {
    const a = Buffer.from(headerSecret);
    const b = Buffer.from(WEBHOOK_SECRET);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }

  const sig = req.headers["x-vikunja-signature"];
  if (typeof sig === "string" && sig.length > 0) {
    const expected = crypto
      .createHmac("sha256", WEBHOOK_SECRET)
      .update(rawBody)
      .digest("hex");
    const cleanSig = sig.replace(/^sha256=/i, "");
    const a = Buffer.from(cleanSig);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }

  return false;
}

function extractIds(data) {
  if (!data || typeof data !== "object") {
    return { projectId: null, taskId: null };
  }
  const task = data.task || (data.id && data.title ? data : null);
  const project = data.project || null;

  const taskId = task?.id ?? data.task_id ?? null;
  const projectId =
    project?.id ?? task?.project_id ?? data.project_id ?? null;

  return { projectId, taskId };
}

function normalizeWebhook(payload) {
  const eventName =
    payload?.event_name || payload?.event || "vikunja.event";
  const timestamp = payload?.time || new Date().toISOString();
  const data = payload?.data ?? payload ?? {};
  const { projectId, taskId } = extractIds(data);

  return {
    id: crypto.randomUUID(),
    event: eventName,
    timestamp,
    projectId,
    taskId,
    data,
  };
}

function broadcastEvent(normalized) {
  const serialized = JSON.stringify(normalized);
  let sseDelivered = 0;
  let wsDelivered = 0;

  for (const [clientId, client] of sseClients.entries()) {
    if (
      client.projectIdFilter !== null &&
      normalized.projectId !== null &&
      String(normalized.projectId) !== String(client.projectIdFilter)
    ) {
      continue;
    }
    try {
      client.res.write(
        `id: ${normalized.id}\nevent: ${normalized.event}\ndata: ${serialized}\n\n`
      );
      sseDelivered++;
    } catch {
      sseClients.delete(clientId);
    }
  }

  for (const ws of wsClients) {
    if (ws.readyState !== 1) continue;
    if (
      ws.projectIdFilter !== null &&
      normalized.projectId !== null &&
      String(normalized.projectId) !== String(ws.projectIdFilter)
    ) {
      continue;
    }
    try {
      ws.send(serialized);
      wsDelivered++;
    } catch {
      wsClients.delete(ws);
    }
  }

  return { sse: sseDelivered, ws: wsDelivered };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname;

  if (req.method === "OPTIONS") {
    setCorsHeaders(res);
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method === "GET" && pathname === "/health") {
    sendJson(res, 200, {
      status: "ok",
      service: "vikunja-realtime-bridge",
      uptimeSeconds: Math.floor(process.uptime()),
      clients: {
        sse: sseClients.size,
        ws: wsClients.size,
      },
    });
    return;
  }

  if (req.method === "GET" && pathname === "/events") {
    const clientId = crypto.randomUUID();
    const projectIdFilter = url.searchParams.get("project_id");

    setCorsHeaders(res);
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });

    const connectedPayload = JSON.stringify({
      clientId,
      timestamp: new Date().toISOString(),
      projectIdFilter,
    });
    res.write(`event: connected\ndata: ${connectedPayload}\n\n`);

    sseClients.set(clientId, { res, projectIdFilter });

    req.on("close", () => {
      sseClients.delete(clientId);
    });
    return;
  }

  if (
    req.method === "POST" &&
    (pathname === "/webhook" || pathname === "/webhooks/vikunja")
  ) {
    try {
      const rawBody = await readBody(req);
      if (!verifyWebhookAuth(req, rawBody)) {
        sendJson(res, 401, { error: "Invalid webhook signature or secret" });
        return;
      }

      let payload = {};
      if (rawBody.length > 0) {
        payload = JSON.parse(rawBody.toString("utf8"));
      }

      const normalized = normalizeWebhook(payload);
      const delivered = broadcastEvent(normalized);
      sendJson(res, 202, {
        ok: true,
        id: normalized.id,
        event: normalized.event,
        delivered,
      });
    } catch (err) {
      const status = err.message === "Payload too large" ? 413 : 400;
      sendJson(res, status, { error: err.message || "Bad request" });
    }
    return;
  }

  sendJson(res, 404, { error: "Not found" });
});

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname !== "/" && url.pathname !== "/ws") {
    socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.projectIdFilter = url.searchParams.get("project_id");
    ws.isAlive = true;
    wsClients.add(ws);

    ws.send(
      JSON.stringify({
        type: "connected",
        clientId: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
      })
    );

    ws.on("pong", () => {
      ws.isAlive = true;
    });

    ws.on("message", (msg) => {
      if (msg.toString().trim() === "ping") {
        ws.send(JSON.stringify({ type: "pong", timestamp: new Date().toISOString() }));
      }
    });

    ws.on("close", () => {
      wsClients.delete(ws);
    });
  });
});

const heartbeatTimer = setInterval(() => {
  for (const [clientId, client] of sseClients.entries()) {
    try {
      client.res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch {
      sseClients.delete(clientId);
    }
  }

  for (const ws of wsClients) {
    if (!ws.isAlive) {
      ws.terminate();
      wsClients.delete(ws);
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, HEARTBEAT_INTERVAL_MS);

function shutdown() {
  clearInterval(heartbeatTimer);
  for (const client of sseClients.values()) {
    try {
      client.res.end();
    } catch {}
  }
  sseClients.clear();
  for (const ws of wsClients) {
    try {
      ws.close(1001, "Server shutting down");
    } catch {}
  }
  wsClients.clear();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`vikunja-realtime-bridge listening on :${PORT}`);
});
