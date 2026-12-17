// Minimal local impersonation of Supabase (GoTrue + PostgREST) for E2E.
// Listens on localhost only. Fake data only. No outbound network.
import http from "node:http";
import { FIXTURES, USERS } from "./fixtures.mjs";

const PORT = Number(process.env.STUB_PORT || 54399);
const log = [];
// Library progress written by a signed-in learner (keyed by the user id found in the bearer token).
const libraryProgress = new Map();
const stepProgress = new Map();
// Refresh tokens are single use, like the real auth server: a second use is refused.
const spentRefresh = new Set();

function tokenUser(req) {
  const auth = req.headers["authorization"] || "";
  const t = auth.replace(/^Bearer\s+/i, "");
  return USERS.find((u) => u.token === t) || null;
}

function parseFilters(url) {
  const out = [];
  for (const [k, v] of url.searchParams) {
    if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(k)) continue;
    const m = /^(eq|neq|in|is|gte|lte|gt|lt|like|ilike|not|or)\.(.*)$/.exec(v);
    if (m) out.push({ col: k, op: m[1], val: m[2] });
  }
  return out;
}
function matches(row, f) {
  const cell = row[f.col];
  const s = cell === null || cell === undefined ? null : String(cell);
  switch (f.op) {
    case "eq": return s === f.val;
    case "neq": return s !== f.val;
    case "in": return f.val.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")).includes(s);
    case "is": return f.val === "null" ? s === null : String(cell) === f.val;
    case "gte": return s !== null && s >= f.val;
    case "lte": return s !== null && s <= f.val;
    case "gt": return s !== null && s > f.val;
    case "lt": return s !== null && s < f.val;
    default: return true;
  }
}

const broken = new Set();
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks).toString();
  const send = (code, obj, headers = {}) => {
    res.writeHead(code, { "content-type": "application/json", ...headers });
    res.end(obj === undefined ? "" : JSON.stringify(obj));
  };
  if (url.pathname === "/__log") return send(200, log);
  if (url.pathname === "/__reset") { log.length = 0; broken.clear(); libraryProgress.clear(); stepProgress.clear(); spentRefresh.clear(); return send(200, { ok: true }); }
  // Test-only: /__break?table=x answers reads of x with a wrong-shaped body, /__break?table=write:x
  // fails writes to x with a 500, so a page that depends on it throws while rendering. /__reset clears both.
  if (url.pathname === "/__break") { broken.add(url.searchParams.get("table")); return send(200, { ok: true }); }
  if (url.pathname === "/__progress") return send(200, [...libraryProgress.values()]);
  if (url.pathname === "/__steps") return send(200, [...stepProgress.values()]);
  const user = tokenUser(req);
  log.push(`${req.method} ${url.pathname}${url.search.slice(0, 120)}`);

  if (url.pathname === "/auth/v1/user") {
    if (!user) return send(401, { code: 401, msg: "invalid JWT" });
    return send(200, { id: user.id, aud: "authenticated", role: "authenticated", email: user.email, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" });
  }
  if (url.pathname.startsWith("/auth/v1/")) {
    if (url.pathname.endsWith("/otp") || url.pathname.endsWith("/verify")) return send(200, {});
    if (url.pathname.endsWith("/token")) {
      // Refresh grant: "rt-<userKey>-<n>" is accepted once and rotated to n+1.
      let rt = ""; try { rt = JSON.parse(body || "{}").refresh_token || ""; } catch {}
      const m = /^rt-(\w+)-(\d+)$/.exec(rt);
      const u = m && USERS.find((x) => x.key === m[1]);
      if (!u || spentRefresh.has(rt)) return send(400, { error: "invalid_grant", error_code: "refresh_token_already_used", error_description: "Invalid Refresh Token: Already Used" });
      spentRefresh.add(rt);
      log.push(`REFRESH ${u.key}`);
      const user = { id: u.id, email: u.email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
      return send(200, { access_token: u.token, refresh_token: `rt-${u.key}-${Number(m[2]) + 1}`, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user });
    }
    if (url.pathname.endsWith("/logout")) return send(204);
    return send(200, {});
  }
  if (url.pathname.startsWith("/rest/v1/rpc/")) return send(200, null);
  if (url.pathname.startsWith("/rest/v1/")) {
    const table = url.pathname.slice("/rest/v1/".length);
    if (req.method !== "GET" && req.method !== "HEAD") {
      if (broken.has(`write:${table}`)) return send(500, { message: "stub: write failed" });
      log.push(`WRITE ${req.method} ${table} as ${user ? user.key : "anon"} ${body.slice(0, 200)}`);
      let parsed = []; try { parsed = JSON.parse(body || "[]"); } catch {}
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      if (table === "library_progress" && user) {
        // Like the owner-only RLS policy: only the caller's own rows are written.
        for (const r of arr) if (r.student_id === user.id) libraryProgress.set(`${r.student_id}:${r.video_id}`, { last_opened_at: new Date().toISOString(), watched: false, ...libraryProgress.get(`${r.student_id}:${r.video_id}`), ...r });
      }
      if (table === "library_step_progress" && user) {
        // Owner-only like the RLS policy; an upsert merges, so omitted columns (done) keep their value.
        for (const r of arr) if (r.student_id === user.id) stepProgress.set(`${r.student_id}:${r.step_id}`, { checked: [], done: false, ...stepProgress.get(`${r.student_id}:${r.step_id}`), ...r });
      }
      return send(req.method === "POST" ? 201 : 200, (req.headers.prefer || "").includes("return=representation") ? arr : undefined);
    }
    if (broken.has(table)) return send(200, { broken: true });
    let rows = (FIXTURES(user)[table] || []).slice();
    if (table === "library_progress") rows = user ? [...libraryProgress.values()].filter((r) => r.student_id === user.id) : [];
    if (table === "library_step_progress") rows = user ? [...stepProgress.values()].filter((r) => r.student_id === user.id) : [];
    for (const f of parseFilters(url)) rows = rows.filter((r) => matches(r, f));
    const lim = url.searchParams.get("limit"); if (lim) rows = rows.slice(0, Number(lim));
    const accept = req.headers.accept || "";
    const total = rows.length;
    const hdr = { "content-range": `0-${Math.max(total - 1, 0)}/${total}` };
    if (req.method === "HEAD") { res.writeHead(200, hdr); return res.end(); }
    if (accept.includes("vnd.pgrst.object")) {
      if (rows.length !== 1) return send(406, { code: "PGRST116", details: `The result contains ${rows.length} rows`, hint: null, message: "JSON object requested, multiple (or no) rows returned" });
      return send(200, rows[0], hdr);
    }
    return send(200, rows, hdr);
  }
  send(404, { error: "stub: unknown path" });
});
server.listen(PORT, "127.0.0.1", () => console.log(`supabase stub on ${PORT}`));
