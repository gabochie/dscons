/**
 * DS Construction engagement workspace — access gate (Pages advanced mode).
 *
 * The password lives only in the Pages secret GATE_PASSWORD; it is never
 * written into source or committed to git. A successful login issues a
 * 12-hour HMAC-signed, HttpOnly, Secure cookie.
 */

const enc = new TextEncoder();
const COOKIE = "ds_gate";
const WINDOW_SECONDS = 12 * 60 * 60;

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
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

function readCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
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

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const secret = (env.GATE_PASSWORD || "").trim();

    // Certificate validation must stay reachable before the custom domain
    // activates. A favicon contains no confidential data. The presentation
    // deck is public (no access code) and only needs its fonts. The entrance
    // splash image backs the public login screen, so it must load without a
    // cookie — it is a single branded marketing visual, nothing more.
    // Everything else, including the onboarding landing page, is behind the gate.
    if (path === "/presentation") {
      return redirect("/presentation/");
    }

    const publicPath =
      path.startsWith("/.well-known/acme-challenge/") ||
      path === "/favicon.svg" ||
      path === "/presentation/" ||
      path.startsWith("/assets/fonts/") ||
      // Spaces may arrive percent-encoded (or not) depending on the client.
      path === "/assets/images/new%20vision%20illustrations/web_ds-construction-headquarters-in-ghana.jpg" ||
      path === "/assets/images/new vision illustrations/web_ds-construction-headquarters-in-ghana.jpg";
    if (publicPath) {
      return env.ASSETS.fetch(request);
    }

    if (!secret) {
      return new Response("Workspace gate is not configured. Set the GATE_PASSWORD Pages secret.", {
        status: 500,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    if (path === "/logout") {
      return redirect("/login/", {
        "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
      });
    }

    if (path === "/login" || path === "/login/") {
      if (request.method === "POST") {
        let submitted = "";
        try {
          const form = await request.formData();
          submitted = String(form.get("password") || "").trim();
        } catch (_) {
          submitted = "";
        }
        const [given, stored] = await Promise.all([sha256(submitted), sha256(secret)]);
        if (!submitted || !equal(given, stored)) {
          return redirect("/login?error=1");
        }
        const token = await issueToken(secret);
        return redirect("/", {
          "Set-Cookie": `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${WINDOW_SECONDS}`,
        });
      }
      if (path === "/login") {
        return redirect("/login/");
      }
      return env.ASSETS.fetch(request);
    }

    const token = readCookie(request, COOKIE);
    if (await validToken(secret, token)) {
      return env.ASSETS.fetch(request);
    }

    return redirect("/login/");
  },
};
