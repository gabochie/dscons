/**
 * DS Construction engagement workspace — access gate + role-based auth
 * (Cloudflare Pages advanced mode).
 *
 * Phase 1 of the super-admin dashboard:
 *   - Per-user accounts in D1 (binding: env.dscons_db), PBKDF2-SHA256 hashes.
 *   - Sessions: 256-bit random token, stored SHA-256-hashed, HttpOnly cookie.
 *   - Roles enforced server-side: super_admin > staff_admin > user.
 *   - Login throttling: 5 failed attempts / email+IP / 15 minutes.
 *
 * Recovery paths (both pre-date per-user accounts and are owner-only):
 *   1. The GATE_PASSWORD Pages secret still logs in as the shared-login
 *      super-admin user, so the owner can never be locked out.
 *   2. An old ds_gate HMAC cookie (issued before this deploy) is still
 *      accepted as super_admin until it expires (<= 12h).
 * Remove GATE_PASSWORD from the Pages secrets to retire path 1.
 */

const enc = new TextEncoder();
const COOKIE = "ds_gate"; // legacy shared-password session
const SESS_COOKIE = "ds_sess"; // per-user D1 session
const WINDOW_SECONDS = 12 * 60 * 60;
const PBKDF2_ITERATIONS = 100000;
const MAX_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
const SHARED_EMAIL = "shared-secret@ds.local";
const ROLES = ["user", "staff_admin", "super_admin"];
const RANK = { user: 1, staff_admin: 2, super_admin: 3 };

/* ---------------------------------------------------------------- helpers */

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(h) {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(h.substr(i * 2, 2), 16);
  return out;
}

function randomHex(bytes) {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return hex(b);
}

async function sha256(value) {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(value)));
}

async function hmac(key, message) {
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
}

function equal(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: hexToBytes(saltHex), iterations: PBKDF2_ITERATIONS },
    key,
    256,
  );
  return hex(bits);
}

function generatePassword() {
  const words = [
    "amber", "cobalt", "harbor", "lantern", "meadow", "quartz",
    "summit", "timber", "vellum", "zephyr", "granite", "indigo",
  ];
  const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0];
  return `${words[rnd() % words.length]}-${words[rnd() % words.length]}-${1000 + (rnd() % 9000)}-DS`;
}

function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("="),
      _ = key;
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function redirect(location, headers = {}) {
  return new Response(null, {
    status: 303,
    headers: { Location: location, "Cache-Control": "no-store", ...headers },
  });
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function readJson(request) {
  try {
    return await request.json();
  } catch (_) {
    return {};
  }
}

function denyPage() {
  return new Response(
    `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not available to your account</title>
<style>
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center;
         background:#0d1218; color:#f4efe2; font:15px/1.6 "Segoe UI",Arial,sans-serif; }
  .box { max-width:420px; padding:36px; border:1px solid #2b3541; background:rgba(13,18,24,.8); text-align:center; }
  .mark { width:46px; height:46px; margin:0 auto 18px; border:1px solid #dca62c; color:#dca62c;
          display:flex; align-items:center; justify-content:center; font:700 16px/1 Georgia,serif;
          transform:skew(-8deg); background:rgba(13,18,24,.55); }
  h1 { font:400 24px/1.2 Georgia,serif; margin:0 0 10px; }
  p { color:#a8a094; font-size:14px; }
  a { display:inline-block; margin-top:18px; color:#dca62c; font-size:13px; letter-spacing:.06em; }
</style></head><body><div class="box">
<div class="mark">DS</div>
<h1>Not available to your account</h1>
<p>This section needs a different role. Ask the workspace super admin if you need access.</p>
<a href="/dashboard/">← Back to dashboard</a>
</div></body></html>`,
    { status: 403, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

/* ------------------------------------------------------------ legacy gate */

async function issueToken(secret) {
  const expires = Math.floor(Date.now() / 1000) + WINDOW_SECONDS;
  const signature = await hmac(secret, `ds-workspace:${expires}`);
  return `${expires}.${signature}`;
}

async function validToken(secret, token) {
  if (!token || token.indexOf(".") < 0) return false;
  const [expiresRaw, signature] = token.split(".");
  const expires = Number(expiresRaw);
  if (!Number.isFinite(expires) || expires < Math.floor(Date.now() / 1000)) return false;
  const expected = await hmac(secret, `ds-workspace:${expires}`);
  return equal(signature, expected);
}

/* --------------------------------------------------------------- sessions */

async function sessionUser(env, token) {
  if (!token || !env.dscons_db) return null;
  const tokenHash = await sha256(token);
  const row = await env.dscons_db
    .prepare(
      `SELECT u.id, u.email, u.display_name, u.role, u.must_change, u.status, s.expires_at
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`,
    )
    .bind(tokenHash)
    .first();
  if (!row) return null;
  if (row.status !== "active" || row.expires_at < Math.floor(Date.now() / 1000)) return null;
  return row;
}

async function resolveUser(request, env) {
  const token = readCookie(request, SESS_COOKIE);
  if (token) {
    const u = await sessionUser(env, token);
    if (u) return u;
  }
  // Owner recovery: legacy shared-password cookie still counts as super admin.
  const secret = (env.GATE_PASSWORD || "").trim();
  const legacy = readCookie(request, COOKIE);
  if (secret && legacy && (await validToken(secret, legacy))) {
    return {
      id: 0,
      email: "shared-secret@ds.local",
      display_name: "Owner (shared login)",
      role: "super_admin",
      must_change: 0,
    };
  }
  return null;
}

async function ensureSharedUser(env) {
  const db = env.dscons_db;
  const existing = await db
    .prepare("SELECT id FROM users WHERE email = ?")
    .bind(SHARED_EMAIL)
    .first();
  if (existing) return existing.id;
  const salt = randomHex(16);
  const hash = await hashPassword(randomHex(32), salt);
  const res = await db
    .prepare(
      `INSERT INTO users (email, display_name, role, password_hash, password_salt, must_change)
       VALUES (?, ?, 'super_admin', ?, ?, 0)`,
    )
    .bind(SHARED_EMAIL, "Owner (shared login)", hash, salt)
    .run();
  return res.meta.last_row_id;
}

/* ---------------------------------------------------------------- routing */

function canAccess(role, path) {
  if (path.startsWith("/admin")) return role === "super_admin";
  if (path.startsWith("/api/users")) return role === "super_admin";
  if (path === "/api/me" || path === "/api/password") return true;
  if (path.startsWith("/api/")) return false;
  if (
    path.startsWith("/documents/internal/") ||
    path.startsWith("/tools/") ||
    path.startsWith("/source/") ||
    path.startsWith("/workspace")
  ) {
    return RANK[role] >= RANK.staff_admin;
  }
  // /, /dashboard/, /presentation/, /documents/client/, /documents/heritage-photos/, assets
  return true;
}

function isPublic(path) {
  return (
    path.startsWith("/.well-known/acme-challenge/") ||
    path === "/favicon.svg" ||
    path.startsWith("/assets/fonts/") ||
    // Splash + login background: one branded marketing visual, no confidential data.
    path === "/assets/images/new%20vision%20illustrations/web_ds-construction-headquarters-in-ghana.jpg" ||
    path === "/assets/images/new vision illustrations/web_ds-construction-headquarters-in-ghana.jpg"
  );
}

async function serveAssets(request, env, user) {
  const res = await env.ASSETS.fetch(request);
  const ct = res.headers.get("content-type") || "";
  if (!ct.includes("text/html") || !user) return res;
  let text;
  try {
    text = await res.clone().text();
  } catch (_) {
    return res;
  }
  const marker = "/*DS_USER*/null";
  const hasMarker = text.includes(marker);
  const info = JSON.stringify({
    email: user.email,
    name: user.display_name,
    role: user.role,
    must_change: !!user.must_change,
  });
  // Role-label placeholder on the landing page, only substituted for roles we know.
  const ROLE_LABELS = { user: "User", staff_admin: "Staff admin", super_admin: "Super admin" };
  const roleLabel = ROLE_LABELS[user.role] || "User";
  if (!hasMarker && !text.includes("{{ROLE_LABEL}}")) return res;
  const rendered = text.replace("{{ROLE_LABEL}}", roleLabel);
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  return new Response(hasMarker ? rendered.replace(marker, info) : rendered, {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

/* ------------------------------------------------------------------ login */

async function handleLogin(request, env, url) {
  let email = "";
  let password = "";
  try {
    const form = await request.formData();
    email = String(form.get("email") || "").trim().toLowerCase();
    password = String(form.get("password") || "");
  } catch (_) {
    /* fall through */
  }
  if (!password || (!email && !env.dscons_db)) return redirect("/login/?error=1");

  const secret = (env.GATE_PASSWORD || "").trim();

  // No D1 binding: fall back to the original shared-password gate.
  if (!env.dscons_db) {
    if (!secret) {
      return new Response("Workspace gate is not configured.", {
        status: 500,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    const [given, stored] = await Promise.all([sha256(password), sha256(secret)]);
    if (!email || !equal(given, stored)) return redirect("/login/?error=1");
    const token = await issueToken(secret);
    return redirect("/dashboard/", {
      "Set-Cookie": `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${WINDOW_SECONDS}`,
    });
  }

  const db = env.dscons_db;
  const ip = request.headers.get("cf-connecting-ip") || "unknown";

  const locked = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM login_attempts
        WHERE email = ? AND ip = ? AND ok = 0
          AND created_at > datetime('now', ?)`,
    )
    .bind(email || "-", ip, `-${LOCKOUT_MINUTES} minutes`)
    .first();
  if (locked && locked.n >= MAX_ATTEMPTS) return redirect("/login/?error=2");

  const user = email
    ? await db
        .prepare("SELECT * FROM users WHERE email = ? AND status = 'active'")
        .bind(email)
        .first()
    : null;

  let ok = false;
  let targetId = null;
  if (user) {
    const candidate = await hashPassword(password, user.password_salt);
    if (equal(candidate, user.password_hash)) {
      ok = true;
      targetId = user.id;
    }
  }
  // Owner recovery: the shared Pages secret always works, whatever the email.
  if (!ok && secret && equal(await sha256(password), await sha256(secret))) {
    ok = true;
    targetId = await ensureSharedUser(env);
  }

  await db
    .prepare("INSERT INTO login_attempts (email, ip, ok) VALUES (?, ?, ?)")
    .bind(email || "-", ip, ok ? 1 : 0)
    .run();

  if (!ok) {
    await recordActivity(env, { id: user ? user.id : null, email: email || "-", role: user ? user.role : "" },
      "login_failed", "", "bad credentials");
    return redirect("/login/?error=1");
  }

  await db
    .prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?")
    .bind(targetId)
    .run();
  await db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(Date.now() / 1000).run();

  const token = randomHex(32);
  await db
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256(token), targetId, Math.floor(Date.now() / 1000) + WINDOW_SECONDS)
    .run();

  // Log a successful login for analytics (identity server-stamped).
  const loginRole = user && user.id === targetId ? user.role : "super_admin";
  const loginEmail = user && user.id === targetId ? user.email : email || SHARED_EMAIL;
  await recordActivity(env, { id: targetId, email: loginEmail, role: loginRole }, "login", "", "");

  const mustChange = user && user.id === targetId && user.must_change;
  return redirect(mustChange ? "/dashboard/?force_password=1" : "/dashboard/", {
    "Set-Cookie": `${SESS_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${WINDOW_SECONDS}`,
  });
}

async function handleLogout(request, env) {
  const token = readCookie(request, SESS_COOKIE);
  if (token && env.dscons_db) {
    try {
      const u = await sessionUser(env, token);
      if (u) await recordActivity(env, u, "logout", "", "");
      await env.dscons_db
        .prepare("DELETE FROM sessions WHERE token_hash = ?")
        .bind(await sha256(token))
        .run();
    } catch (_) {
      /* best effort */
    }
  }
  const headers = new Headers({ Location: "/login/", "Cache-Control": "no-store" });
  headers.append(
    "Set-Cookie",
    `${SESS_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
  );
  headers.append("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  return new Response(null, { status: 303, headers });
}

/* ------------------------------------------------------------------- APIs */

/* --------------------------------------------- activity + analytics */

// Server-side activity recorder. Never throws; identity is stamped server-side,
// so a client can only ever log activity as itself.
async function recordActivity(env, user, event, view, detail) {
  try {
    await env.dscons_db
      .prepare(
        `INSERT INTO activity_log (user_id, user_email, role, event, view, detail)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        user ? user.id ?? null : null,
        user ? String(user.email || "") : "",
        user ? String(user.role || "") : "",
        event,
        view || "",
        (detail || "").slice(0, 500),
      )
      .run();
  } catch (_) {
    /* telemetry must never break the request */
  }
}

const TRACK_EVENTS = ["view", "open_doc", "action"];
const TRACK_STR_RE = /^[a-z0-9 _:\-\.\/#@]+$/i;

async function apiTrack(request, env, user) {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return json({ error: "Bad origin." }, 403);
  const body = await readJson(request);
  const event = String(body.event || "").toLowerCase();
  const view = String(body.view || "").slice(0, 64);
  const detail = String(body.detail || "").slice(0, 500);
  if (!TRACK_EVENTS.includes(event)) return json({ error: "Invalid event." }, 400);
  if (view && !TRACK_STR_RE.test(view)) return json({ error: "Invalid view." }, 400);
  await recordActivity(env, user, event, view, detail);
  return json({ ok: true });
}

async function apiAnalytics(env, user) {
  if (user.role !== "super_admin") return json({ error: "Forbidden." }, 403);
  const db = env.dscons_db;

  const users = (await db
    .prepare(
      `SELECT id, email, display_name, role, status, created_at, last_login_at
         FROM users ORDER BY id`,
    )
    .all()).results || [];

  const activity = (await db
    .prepare(`SELECT * FROM activity_log ORDER BY id DESC LIMIT 5000`)
    .all()).results || [];

  const loginAttempts = (await db
    .prepare(`SELECT * FROM login_attempts ORDER BY id DESC LIMIT 500`)
    .all()).results || [];

  const now = Date.now();
  const DAY = 86400000;
  const ts = (s) => {
    if (!s) return 0;
    const t = Date.parse(s.endsWith("Z") ? s : s.replace(" ", "T") + "Z");
    return Number.isFinite(t) ? t : 0;
  };
  const todayStart = new Date(new Date(now).toISOString().slice(0, 10)).getTime();
  const sevenDays = now - 7 * DAY;

  // ---- per-user aggregation (identity = server-stamped; only own-activity totals exposed to admin)
  const perUser = new Map();
  for (const u of users) {
    perUser.set(u.id, {
      id: u.id, email: u.email, name: u.display_name, role: u.role, status: u.status,
      created_at: u.created_at, last_login_at: u.last_login_at,
      logins: 0, login_failures: 0, views: 0, opens: 0, actions: 0, total_events: 0,
      last_activity: null, top_views: {},
    });
  }
  // Failed logins for unknown emails are tracked in login_attempts, not per known user.
  const orphanFailedLogins = loginAttempts.filter((a) => !a.ok).length;

  let loginsToday = 0, logins7d = 0, eventsToday = 0, events7d = 0;
  const activeUsers7d = new Set();
  const viewBreakdown = {};
  const eventBreakdown = {};

  for (const a of activity) {
    const t = ts(a.created_at);
    eventBreakdown[a.event] = (eventBreakdown[a.event] || 0) + 1;
    if (t >= todayStart) eventsToday += 1;
    if (t >= sevenDays) { events7d += 1; if (a.user_id != null) activeUsers7d.add(a.user_id); }

    if (a.event === "view" && a.view) viewBreakdown[a.view] = (viewBreakdown[a.view] || 0) + 1;

    const p = a.user_id != null ? perUser.get(a.user_id) : null;
    if (p) {
      p.total_events += 1;
      if (a.event === "login") { p.logins += 1; if (t >= todayStart) loginsToday += 1; if (t >= sevenDays) logins7d += 1; }
      else if (a.event === "login_failed") p.login_failures += 1;
      else if (a.event === "view") { p.views += 1; if (a.view) p.top_views[a.view] = (p.top_views[a.view] || 0) + 1; }
      else if (a.event === "open_doc") p.opens += 1;
      else if (a.event === "action") p.actions += 1;
      if (!p.last_activity || t > ts(p.last_activity)) p.last_activity = a.created_at;
    } else if (a.event === "login") {
      if (t >= todayStart) loginsToday += 1;
      if (t >= sevenDays) logins7d += 1;
    }
  }

  const perUserArr = [...perUser.values()].map((p) => ({
    ...p,
    top_views: Object.entries(p.top_views).sort((x, y) => y[1] - x[1]).slice(0, 5)
      .map(([view, count]) => ({ view, count })),
  })).sort((x, y) => y.total_events - x.total_events);

  // ---- recent activity feed (latest first)
  const recent = activity.slice(0, 60).map((a) => ({
    user_email: a.user_email, role: a.role, event: a.event, view: a.view,
    detail: a.detail, created_at: a.created_at,
  }));

  // ---- login log: successful + failed, newest first
  const loginLog = loginAttempts.slice(0, 60).map((a) => ({
    email: a.email, ok: !!a.ok, created_at: a.created_at,
  }));

  const activeUsers = users.filter((u) => u.status === "active").length;
  const byRole = { user: 0, staff_admin: 0, super_admin: 0 };
  for (const u of users) byRole[u.role] = (byRole[u.role] || 0) + 1;

  return json({
    summary: {
      total_users: users.length,
      active_users: activeUsers,
      by_role: byRole,
      logins_today: loginsToday,
      logins_7d: logins7d,
      active_users_7d: activeUsers7d.size,
      events_today: eventsToday,
      events_7d: events7d,
      failed_logins_total: orphanFailedLogins,
    },
    views_breakdown: Object.entries(viewBreakdown).sort((x, y) => y[1] - x[1])
      .map(([view, count]) => ({ view, count })),
    events_breakdown: eventBreakdown,
    per_user: perUserArr,
    recent_activity: recent,
    login_log: loginLog,
    generated_at: new Date(now).toISOString(),
  });
}

async function apiPassword(request, env, user) {
  const body = await readJson(request);
  const current = String(body.current || "");
  const next = String(body.next || "");
  if (next.length < 10) return json({ error: "New password must be at least 10 characters." }, 400);
  const row = await env.dscons_db
    .prepare("SELECT * FROM users WHERE id = ? AND status = 'active'")
    .bind(user.id)
    .first();
  if (!row) return json({ error: "Account not found." }, 401);
  const candidate = await hashPassword(current, row.password_salt);
  if (!equal(candidate, row.password_hash)) {
    return json({ error: "Current password is incorrect." }, 403);
  }
  const salt = randomHex(16);
  const hash = await hashPassword(next, salt);
  await env.dscons_db
    .prepare(
      "UPDATE users SET password_hash = ?, password_salt = ?, must_change = 0 WHERE id = ?",
    )
    .bind(hash, salt, row.id)
    .run();
  return json({ ok: true });
}

async function apiUsers(request, env, actor) {
  const db = env.dscons_db;
  if (request.method === "GET") {
    const rows = await db
      .prepare(
        `SELECT id, email, display_name, role, status, must_change, created_at, last_login_at
           FROM users ORDER BY id`,
      )
      .all();
    return json({ users: rows.results || [] });
  }
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const body = await readJson(request);
  const action = String(body.action || "");

  if (action === "create") {
    const email = String(body.email || "").trim().toLowerCase();
    const name = String(body.display_name || "").trim();
    const role = String(body.role || "");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: "Invalid email address." }, 400);
    if (!name) return json({ error: "Display name is required." }, 400);
    if (!ROLES.includes(role)) return json({ error: "Invalid role." }, 400);
    const exists = await db.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
    if (exists) return json({ error: "That email already has an account." }, 409);
    let password = String(body.password || "");
    let mustChange = 0;
    if (password) {
      if (password.length < 10) {
        return json({ error: "Password must be at least 10 characters." }, 400);
      }
    } else {
      password = generatePassword();
      mustChange = 1;
    }
    const salt = randomHex(16);
    const hash = await hashPassword(password, salt);
    const res = await db
      .prepare(
        `INSERT INTO users (email, display_name, role, password_hash, password_salt, must_change)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(email, name, role, hash, salt, mustChange)
      .run();
    return json({ ok: true, id: res.meta.last_row_id, password: mustChange ? password : null });
  }

  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1) return json({ error: "Invalid user id." }, 400);
  const target = await db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
  if (!target) return json({ error: "User not found." }, 404);

  if (action === "update") {
    const role = body.role !== undefined ? String(body.role) : target.role;
    const status = body.status !== undefined ? String(body.status) : target.status;
    const name = body.display_name !== undefined ? String(body.display_name).trim() : target.display_name;
    if (!ROLES.includes(role)) return json({ error: "Invalid role." }, 400);
    if (!["active", "disabled"].includes(status)) return json({ error: "Invalid status." }, 400);
    if (!name) return json({ error: "Display name is required." }, 400);
    if (actor.id === id && (role !== actor.role || status === "disabled")) {
      return json({ error: "You cannot change or disable your own account." }, 400);
    }
    // Never let the last active super admin be demoted or disabled.
    if (actor.role === "super_admin" && target.role === "super_admin" && (role !== "super_admin" || status === "disabled")) {
      const others = await db
        .prepare(
          "SELECT COUNT(*) AS n FROM users WHERE role = 'super_admin' AND status = 'active' AND id != ?",
        )
        .bind(id)
        .first();
      if (!others || others.n < 1) {
        return json({ error: "At least one active super admin must remain." }, 400);
      }
    }
    await db
      .prepare("UPDATE users SET display_name = ?, role = ?, status = ? WHERE id = ?")
      .bind(name, role, status, id)
      .run();
    if (status === "disabled") {
      await db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id).run();
    }
    return json({ ok: true });
  }

  if (action === "reset") {
    const password = generatePassword();
    const salt = randomHex(16);
    const hash = await hashPassword(password, salt);
    await db
      .prepare(
        "UPDATE users SET password_hash = ?, password_salt = ?, must_change = 1 WHERE id = ?",
      )
      .bind(hash, salt, id)
      .run();
    await db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id).run();
    return json({ ok: true, password });
  }

  return json({ error: "Unknown action." }, 400);
}

/* ------------------------------------------------------- strategy (Phase 2) */

const DAY_STATUSES = ["planned", "done", "skipped"];
const DAY_CATEGORIES = ["prospecting", "proof", "fulfilment", "admin"];

async function apiStrategy(request, env, user) {
  const db = env.dscons_db;
  const url = new URL(request.url);

  /* --------------------------------------------------- 2027 monthly plan */
  if (url.pathname === "/api/strategy/months") {
    if (request.method === "GET") {
      const rows = await db.prepare("SELECT * FROM strategy_months ORDER BY month").all();
      const months = rows.results || [];
      const totals = {
        count: months.length,
        budget_ghs: 0,
        revenue_target_ghs: 0,
        by_status: { draft: 0, approved: 0 },
      };
      for (const m of months) {
        totals.budget_ghs += Number(m.budget_ghs) || 0;
        totals.revenue_target_ghs += Number(m.revenue_target_ghs) || 0;
        totals.by_status[m.status] = (totals.by_status[m.status] || 0) + 1;
      }
      return json({ months, totals });
    }
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

    const body = await readJson(request);
    const id = Number(body.id);
    if (!Number.isInteger(id) || id < 1) return json({ error: "Invalid month id." }, 400);
    const target = await db.prepare("SELECT * FROM strategy_months WHERE id = ?").bind(id).first();
    if (!target) return json({ error: "Month not found." }, 404);

    // Approving or editing the yearly strategy is super-admin only.
    if (user.role !== "super_admin") return json({ error: "Forbidden." }, 403);
    const action = String(body.action || "");

    if (action === "status") {
      const status = String(body.status || "");
      if (!["draft", "approved"].includes(status)) return json({ error: "Invalid status." }, 400);
      await db.prepare("UPDATE strategy_months SET status = ? WHERE id = ?").bind(status, id).run();
      return json({ ok: true });
    }
    if (action === "update") {
      const theme = String(body.theme ?? target.theme).trim();
      const summary = String(body.summary ?? target.summary);
      const budget = Number(body.budget_ghs ?? target.budget_ghs);
      const revenue = Number(body.revenue_target_ghs ?? target.revenue_target_ghs);
      const start = body.cashflow_start ? String(body.cashflow_start) : null;
      const end = body.cashflow_end ? String(body.cashflow_end) : null;
      const activities = String(body.key_activities ?? target.key_activities);
      const dateOk = (v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v);
      if (!theme) return json({ error: "Theme is required." }, 400);
      if (!Number.isFinite(budget) || budget < 0 || !Number.isFinite(revenue) || revenue < 0) {
        return json({ error: "Budget and revenue must be positive numbers." }, 400);
      }
      if (!dateOk(start) || !dateOk(end)) return json({ error: "Dates must be YYYY-MM-DD." }, 400);
      await db
        .prepare(
          `UPDATE strategy_months
              SET theme = ?, summary = ?, budget_ghs = ?, revenue_target_ghs = ?,
                  cashflow_start = ?, cashflow_end = ?, key_activities = ?
            WHERE id = ?`,
        )
        .bind(theme, summary, budget, revenue, start, end, activities, id)
        .run();
      return json({ ok: true });
    }
    return json({ error: "Unknown action." }, 400);
  }

  /* -------------------------------------------------- December daily plan */
  if (request.method === "GET" && url.pathname === "/api/strategy/days") {
    const rows = await db
      .prepare("SELECT * FROM strategy_days ORDER BY day_date, sort_order")
      .all();
    const days = rows.results || [];
    const totals = {
      count: days.length,
      budget_ghs: 0,
      revenue_ghs: 0,
      by_status: { planned: 0, done: 0, skipped: 0 },
      cashflow: {}, // YYYY-MM-DD -> amount expected to land that day
    };
    for (const d of days) {
      totals.budget_ghs += Number(d.budget_ghs) || 0;
      totals.revenue_ghs += Number(d.revenue_ghs) || 0;
      totals.by_status[d.status] = (totals.by_status[d.status] || 0) + 1;
      if (d.cashflow_date && d.status !== "skipped") {
        totals.cashflow[d.cashflow_date] =
          (totals.cashflow[d.cashflow_date] || 0) + (Number(d.revenue_ghs) || 0);
      }
    }
    totals.net_ghs = totals.revenue_ghs - totals.budget_ghs;
    return json({ days, totals });
  }

  if (request.method === "POST" && url.pathname === "/api/strategy/days") {
    const body = await readJson(request);
    const id = Number(body.id);
    if (!Number.isInteger(id) || id < 1) return json({ error: "Invalid day id." }, 400);
    const target = await db
      .prepare("SELECT * FROM strategy_days WHERE id = ?")
      .bind(id)
      .first();
    if (!target) return json({ error: "Day not found." }, 404);

    const action = String(body.action || "status");

    // Staff admins may tick days through their lifecycle.
    if (action === "status") {
      const status = String(body.status || "");
      if (!DAY_STATUSES.includes(status)) return json({ error: "Invalid status." }, 400);
      await db
        .prepare("UPDATE strategy_days SET status = ? WHERE id = ?")
        .bind(status, id)
        .run();
      return json({ ok: true });
    }

    // Editing plan content is super-admin only.
    if (user.role !== "super_admin") return json({ error: "Forbidden." }, 403);
    if (action === "update") {
      const task = String(body.task ?? target.task).trim();
      const owner = String(body.owner ?? target.owner).trim();
      const category = String(body.category ?? target.category);
      const budget = Number(body.budget_ghs ?? target.budget_ghs);
      const revenue = Number(body.revenue_ghs ?? target.revenue_ghs);
      const cashRaw = body.cashflow_date ?? target.cashflow_date;
      const cashflow = cashRaw ? String(cashRaw) : null;
      if (!task) return json({ error: "Task is required." }, 400);
      if (!DAY_CATEGORIES.includes(category)) return json({ error: "Invalid category." }, 400);
      if (!Number.isFinite(budget) || budget < 0 || !Number.isFinite(revenue) || revenue < 0) {
        return json({ error: "Budget and revenue must be positive numbers." }, 400);
      }
      if (cashflow && !/^\d{4}-\d{2}-\d{2}$/.test(cashflow)) {
        return json({ error: "Cashflow date must be YYYY-MM-DD." }, 400);
      }
      await db
        .prepare(
          `UPDATE strategy_days
              SET task = ?, owner = ?, category = ?, budget_ghs = ?,
                  revenue_ghs = ?, cashflow_date = ?
            WHERE id = ?`,
        )
        .bind(task, owner, category, budget, revenue, cashflow, id)
        .run();
      return json({ ok: true });
    }

    return json({ error: "Unknown action." }, 400);
  }

  return json({ error: "Not found." }, 404);
}

/* --------------------------------------------------------------- worker */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    // Directory-URL normalisation (404s otherwise on Pages).
    if (path === "/presentation") return redirect("/presentation/");
    if (path === "/dashboard") return redirect("/dashboard/");
    if (path === "/admin") return redirect("/admin/users/");
    if (path === "/login") {
      if (request.method === "POST") return handleLogin(request, env, url);
      return redirect("/login/");
    }

    if (path === "/login/") {
      if (request.method === "POST") return handleLogin(request, env, url);
      return env.ASSETS.fetch(request);
    }

    if (isPublic(path)) return env.ASSETS.fetch(request);

    if (path === "/logout") return handleLogout(request, env);

    const user = await resolveUser(request, env);
    if (!user) {
      if (path.startsWith("/api/")) return json({ error: "Unauthorized." }, 401);
      return redirect("/login/");
    }

    // Forced password change locks everything except the dashboard itself.
    if (user.must_change) {
      const allowed =
        path.startsWith("/dashboard") ||
        path.startsWith("/assets/") ||
        path === "/favicon.svg" ||
        path === "/api/password" ||
        path === "/api/me" ||
        path === "/api/track" ||
        path === "/logout";
      if (!allowed) return redirect("/dashboard/?force_password=1");
    }

    if (path === "/api/me") {
      return json({
        email: user.email,
        name: user.display_name,
        role: user.role,
        must_change: !!user.must_change,
      });
    }
    if (path === "/api/password") {
      if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
      return apiPassword(request, env, user);
    }
    if (path.startsWith("/api/users")) {
      if (user.role !== "super_admin") return json({ error: "Forbidden." }, 403);
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) return json({ error: "Bad origin." }, 403);
      return apiUsers(request, env, user);
    }
    if (path === "/api/track") return apiTrack(request, env, user);
    // Super-admin oversight: activity metadata only — never another user's workspace content.
    if (path === "/api/analytics") return apiAnalytics(env, user);
    if (path.startsWith("/api/strategy")) {
      if ((RANK[user.role] || 0) < RANK.staff_admin) return json({ error: "Forbidden." }, 403);
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) return json({ error: "Bad origin." }, 403);
      return apiStrategy(request, env, user);
    }
    if (path.startsWith("/api/")) return json({ error: "Not found." }, 404);

    if (!canAccess(user.role, path)) return denyPage();

    return serveAssets(request, env, user);
  },
};
