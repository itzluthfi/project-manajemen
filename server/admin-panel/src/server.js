import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import bcrypt from "bcryptjs";
import nodemailer from "nodemailer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, "../public");

const PORT = parseInt(process.env.PORT || "3458", 10);
const APP_API_URL = (process.env.APP_API_URL || "http://vikunja:3456").replace(/\/+$/, "");
const REALTIME_URL = (process.env.REALTIME_URL || "http://realtime-bridge:3457").replace(/\/+$/, "");
const SESSION_SECRET = process.env.ADMIN_SESSION_SECRET || process.env.VIKUNJA_JWT_SECRET || crypto.randomBytes(32).toString("hex");
const ADMIN_USERS = new Set(
  (process.env.ADMIN_USERS || "admin")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
);

// ── SMTP mailer (opsional, aktif kalau SMTP_HOST ada) ──────────────────────
const SMTP_ENABLED = !!process.env.SMTP_HOST;
const mailer = SMTP_ENABLED
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || "587", 10),
      secure: process.env.SMTP_SECURE === "true",
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    })
  : null;

async function sendMail({ to, subject, html }) {
  if (!mailer) return;
  try {
    await mailer.sendMail({
      from: process.env.SMTP_FROM || `"AKKarya" <${process.env.SMTP_USER}>`,
      to,
      subject,
      html,
    });
    console.log(`[mail] sent "${subject}" → ${to}`);
  } catch (err) {
    console.error("[mail] failed:", err.message);
  }
}

const pool = new pg.Pool({
  host: process.env.PGHOST || "postgres",
  port: parseInt(process.env.PGPORT || "5432", 10),
  database: process.env.PGDATABASE || "vikunja",
  user: process.env.PGUSER || "vikunja",
  password: process.env.PGPASSWORD || "",
});

const auditLogs = [];
function logAudit(actor, action, target) {
  auditLogs.unshift({
    id: crypto.randomUUID(),
    time: new Date().toISOString(),
    actor,
    action,
    target,
  });
  if (auditLogs.length > 50) auditLogs.length = 50;
}

function signToken(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64url");
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [data, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(data).digest("base64url");
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(JSON.stringify(data));
}

function getSession(req) {
  const cookies = parseCookies(req);
  return verifyToken(cookies.akkarya_admin_session);
}

async function handleApi(req, res, pathname) {
  // Public auth endpoints
  if (pathname === "/api/auth/login" && req.method === "POST") {
    const { username, password } = await readJsonBody(req);
    const u = String(username || "").trim();
    const p = String(password || "");
    if (!u || !p) return sendJson(res, 400, { error: "Username dan password wajib diisi." });

    // ── Auth langsung via PostgreSQL (tidak pakai Vikunja API) ──────────────
    const userRow = await pool.query(
      "SELECT id, username, email, name, password, status FROM users WHERE LOWER(username) = LOWER($1)",
      [u]
    );
    if (userRow.rows.length === 0) {
      return sendJson(res, 401, { error: "Username atau password salah." });
    }
    const user = userRow.rows[0];
    if (user.status !== 0) {
      return sendJson(res, 403, { error: "Akun ini dinonaktifkan." });
    }
    const passwordMatch = await bcrypt.compare(p, user.password);
    if (!passwordMatch) {
      return sendJson(res, 401, { error: "Username atau password salah." });
    }
    if (!ADMIN_USERS.has(u.toLowerCase())) {
      return sendJson(res, 403, { error: "Akun ini tidak memiliki akses Admin Panel." });
    }
    // ────────────────────────────────────────────────────────────────────────

    const token = signToken({
      id: user.id,
      username: user.username,
      email: user.email,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    });
    logAudit(user.username, "LOGIN", "Admin Panel");
    return sendJson(
      res,
      200,
      { user: { id: user.id, username: user.username, email: user.email, name: user.name } },
      {
        "Set-Cookie": `akkarya_admin_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200`,
      }
    );
  }

  if (pathname === "/api/auth/logout" && req.method === "POST") {
    return sendJson(
      res,
      200,
      { ok: true },
      { "Set-Cookie": "akkarya_admin_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" }
    );
  }

  const session = getSession(req);
  if (!session) {
    return sendJson(res, 401, { error: "Unauthorized" });
  }

  if (pathname === "/api/auth/me" && req.method === "GET") {
    return sendJson(res, 200, { user: session });
  }

  if (pathname === "/api/overview" && req.method === "GET") {
    const [uRes, pRes, tRes] = await Promise.all([
      pool.query("SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 0)::int AS active FROM users"),
      pool.query("SELECT COUNT(*)::int AS total FROM projects WHERE is_archived = false AND title <> 'Inbox'"),
      pool.query("SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE done = false)::int AS open FROM tasks"),
    ]);

    let realtime = { status: "offline", sseClients: 0, wsClients: 0 };
    try {
      const rt = await fetch(`${REALTIME_URL}/health`, { signal: AbortSignal.timeout(2000) });
      if (rt.ok) realtime = await rt.json();
    } catch {
      // keep offline
    }

    return sendJson(res, 200, {
      users: uRes.rows[0],
      projects: pRes.rows[0],
      tasks: tRes.rows[0],
      realtime,
      auditLogs: auditLogs.slice(0, 15),
    });
  }

  if (pathname === "/api/users" && req.method === "GET") {
    const q = await pool.query(`
      SELECT u.id, u.username, u.email, u.name, u.status, u.created,
        (SELECT COUNT(*)::int FROM users_projects up WHERE up.user_id = u.id) AS shared_projects
      FROM users u
      ORDER BY u.id ASC
    `);
    return sendJson(res, 200, { users: q.rows });
  }

  if (pathname === "/api/users" && req.method === "POST") {
    const { username, email, password, name } = await readJsonBody(req);
    const u = String(username || "").trim();
    const e = String(email || "").trim();
    const p = String(password || "");
    const n = String(name || "").trim();

    if (!u || !e || p.length < 8) {
      return sendJson(res, 400, { error: "Username, email, dan password minimal 8 karakter wajib diisi." });
    }

    const exists = await pool.query(
      "SELECT id FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2)",
      [u, e]
    );
    if (exists.rows.length > 0) {
      return sendJson(res, 409, { error: "Username atau email sudah terdaftar." });
    }

    // ── Langsung insert ke DB (bcrypt $2b$14$), tidak pakai Vikunja API ────
    const hash = await bcrypt.hash(p, 14);
    const ins = await pool.query(
      `INSERT INTO users (username, email, name, password, status, created, updated)
       VALUES ($1, $2, $3, $4, 0, NOW(), NOW())
       RETURNING id, username, email, name, status, created`,
      [u, e, n, hash]
    );
    const newUser = ins.rows[0];

    // Buat Inbox project untuk user baru (diperlukan Vikunja)
    await pool.query(
      `INSERT INTO projects (title, owner_id, is_archived, created, updated)
       VALUES ('Inbox', $1, false, NOW(), NOW())`,
      [newUser.id]
    ).catch(() => {}); // abaikan jika sudah ada

    // Kirim email welcome jika SMTP aktif
    await sendMail({
      to: e,
      subject: "Selamat datang di AKKarya Project Management!",
      html: `
        <div style="font-family:Inter,sans-serif;max-width:480px;margin:auto;padding:32px;">
          <h2 style="color:#1967d2;">Selamat datang, ${n || u}! 👋</h2>
          <p>Akun Anda di <strong>AKKarya Project Management</strong> telah dibuat oleh admin.</p>
          <table style="margin:24px 0;background:#f8fafc;border-radius:8px;padding:16px;width:100%;">
            <tr><td style="color:#64748b;padding:4px 0;">URL</td><td><a href="https://project-manajement.sir-l.web.id">project-manajement.sir-l.web.id</a></td></tr>
            <tr><td style="color:#64748b;padding:4px 0;">Username</td><td><strong>${u}</strong></td></tr>
            <tr><td style="color:#64748b;padding:4px 0;">Password</td><td><strong>${p}</strong></td></tr>
          </table>
          <p style="color:#ef4444;font-size:13px;">⚠️ Segera ganti password setelah login pertama.</p>
          <a href="https://project-manajement.sir-l.web.id" style="display:inline-block;background:#1967d2;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600;">Login Sekarang</a>
          <p style="color:#94a3b8;font-size:12px;margin-top:32px;">AKKarya © 2026</p>
        </div>
      `,
    });
    // ────────────────────────────────────────────────────────────────────────

    logAudit(session.username, "CREATE_USER", u);
    return sendJson(res, 201, { user: newUser });
  }

  const statusMatch = pathname.match(/^\/api\/users\/(\d+)\/status$/);
  if (statusMatch && req.method === "PATCH") {
    const targetId = parseInt(statusMatch[1], 10);
    if (targetId === session.id) {
      return sendJson(res, 400, { error: "Tidak dapat menonaktifkan akun Anda sendiri." });
    }
    const { active } = await readJsonBody(req);
    const newStatus = active ? 0 : 1;
    const upd = await pool.query(
      "UPDATE users SET status = $1, updated = NOW() WHERE id = $2 RETURNING id, username, status",
      [newStatus, targetId]
    );
    if (upd.rows.length === 0) return sendJson(res, 404, { error: "User tidak ditemukan." });
    logAudit(session.username, active ? "ENABLE_USER" : "DISABLE_USER", upd.rows[0].username);
    return sendJson(res, 200, { user: upd.rows[0] });
  }

  const resetMatch = pathname.match(/^\/api\/users\/(\d+)\/reset-password$/);
  if (resetMatch && req.method === "POST") {
    const targetId = parseInt(resetMatch[1], 10);
    const { password } = await readJsonBody(req);
    if (!password || String(password).length < 8) {
      return sendJson(res, 400, { error: "Password baru minimal 8 karakter." });
    }
    const hash = await bcrypt.hash(String(password), 10);
    const upd = await pool.query(
      "UPDATE users SET password = $1, updated = NOW() WHERE id = $2 RETURNING id, username",
      [hash, targetId]
    );
    if (upd.rows.length === 0) return sendJson(res, 404, { error: "User tidak ditemukan." });
    logAudit(session.username, "RESET_PASSWORD", upd.rows[0].username);
    return sendJson(res, 200, { ok: true });
  }

  const deleteUserMatch = pathname.match(/^\/api\/users\/(\d+)$/);
  if (deleteUserMatch && req.method === "DELETE") {
    const targetId = parseInt(deleteUserMatch[1], 10);
    if (targetId === session.id) {
      return sendJson(res, 400, { error: "Tidak dapat menghapus akun Anda sendiri." });
    }
    const uRes = await pool.query("SELECT username FROM users WHERE id = $1", [targetId]);
    if (uRes.rows.length === 0) return sendJson(res, 404, { error: "User tidak ditemukan." });
    await pool.query("DELETE FROM users_projects WHERE user_id = $1", [targetId]);
    await pool.query("DELETE FROM users WHERE id = $1", [targetId]);
    logAudit(session.username, "DELETE_USER", uRes.rows[0].username);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === "/api/projects" && req.method === "GET") {
    const pRes = await pool.query(`
      SELECT p.id, p.title, p.description, p.is_archived, p.owner_id, u.username AS owner_username,
        (SELECT COUNT(*)::int FROM tasks t WHERE t.project_id = p.id) AS task_count,
        (SELECT COUNT(*)::int FROM tasks t WHERE t.project_id = p.id AND t.done = false) AS open_tasks
      FROM projects p
      LEFT JOIN users u ON u.id = p.owner_id
      WHERE p.title <> 'Inbox'
      ORDER BY p.id DESC
    `);

    const mRes = await pool.query(`
      SELECT up.project_id, up.user_id, up.permission, u.username, u.email
      FROM users_projects up
      JOIN users u ON u.id = up.user_id
      ORDER BY up.id ASC
    `);

    const membersByProject = {};
    for (const m of mRes.rows) {
      if (!membersByProject[m.project_id]) membersByProject[m.project_id] = [];
      membersByProject[m.project_id].push(m);
    }

    const projects = pRes.rows.map((p) => ({
      ...p,
      members: membersByProject[p.id] || [],
    }));
    return sendJson(res, 200, { projects });
  }

  const memberPostMatch = pathname.match(/^\/api\/projects\/(\d+)\/members$/);
  if (memberPostMatch && req.method === "POST") {
    const projectId = parseInt(memberPostMatch[1], 10);
    const { userId, permission } = await readJsonBody(req);
    const uid = parseInt(userId, 10);
    const perm = [0, 1, 2].includes(Number(permission)) ? Number(permission) : 0;
    if (!uid) return sendJson(res, 400, { error: "User wajib dipilih." });

    const existing = await pool.query(
      "SELECT id FROM users_projects WHERE project_id = $1 AND user_id = $2",
      [projectId, uid]
    );
    if (existing.rows.length > 0) {
      await pool.query(
        "UPDATE users_projects SET permission = $1, updated = NOW() WHERE id = $2",
        [perm, existing.rows[0].id]
      );
    } else {
      await pool.query(
        "INSERT INTO users_projects (user_id, project_id, permission, created, updated) VALUES ($1, $2, $3, NOW(), NOW())",
        [uid, projectId, perm]
      );
    }
    logAudit(session.username, "SET_PROJECT_ROLE", `project#${projectId} user#${uid} perm=${perm}`);
    return sendJson(res, 200, { ok: true });
  }

  const memberDelMatch = pathname.match(/^\/api\/projects\/(\d+)\/members\/(\d+)$/);
  if (memberDelMatch && req.method === "DELETE") {
    const projectId = parseInt(memberDelMatch[1], 10);
    const uid = parseInt(memberDelMatch[2], 10);
    await pool.query("DELETE FROM users_projects WHERE project_id = $1 AND user_id = $2", [projectId, uid]);
    logAudit(session.username, "REMOVE_PROJECT_MEMBER", `project#${projectId} user#${uid}`);
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: "Not found" });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    let pathname = url.pathname;
    if (pathname.startsWith("/admin-panel")) {
      pathname = pathname.slice("/admin-panel".length) || "/";
    }

    if (pathname === "/health") {
      await pool.query("SELECT 1");
      return sendJson(res, 200, { status: "ok", service: "akkarya-admin-panel" });
    }

    if (pathname.startsWith("/api/")) {
      return await handleApi(req, res, pathname);
    }

    const htmlPath = path.join(PUBLIC_DIR, "index.html");
    const html = fs.readFileSync(htmlPath, "utf8");
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(html);
  } catch (err) {
    console.error("[admin-panel] error:", err);
    sendJson(res, 500, { error: err.message || "Internal server error" });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[akkarya-admin-panel] listening on :${PORT}`);
});
