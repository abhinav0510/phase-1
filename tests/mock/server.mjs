// A local stand-in for Supabase (Auth, PostgREST, Storage) and the n8n webhooks.
//
// The browser tests run the real app against THIS server, so no test can read or
// write the real database, the Pilot sheet or a real mailbox. All data lives in
// memory, is rebuilt from seed.mjs on every start, and vanishes when it stops.
//
// Test-only helpers:  GET /__state?table=x   POST /__reset   GET /__webhooks
// Also a tiny SMTP sink on MOCK_SMTP_PORT: every email the app sends shows up in
// /__webhooks as { kind: "mail", from, to, data }.
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";
import { randomUUID } from "node:crypto";
import { buildSeed, GOOGLE } from "./seed.mjs";

const PORT = Number(process.env.MOCK_PORT ?? 4329);
export const WEBHOOK_SECRET = "test-webhook-secret";

let db, users, files, webhooks, nextId;
const failing = new Set();
const failingTables = new Set();

function reset() {
  const seed = buildSeed();
  db = seed.tables;
  users = seed.users;
  files = new Map();
  webhooks = [];
  nextId = 100000;
}
reset();

// ---------------------------------------------------------------- tokens
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const sessions = new Map(); // refresh token -> user id
const oauthCodes = new Map(); // mock Google code -> email
const recoveryTokens = new Map(); // hashed recovery token -> user id (one use each)

function sessionFor(user) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, email: user.email, role: "authenticated", aud: "authenticated", exp })}.mock`;
  const refresh_token = randomUUID();
  sessions.set(refresh_token, user.id);
  return { access_token, refresh_token, token_type: "bearer", expires_in: 3600, expires_at: exp, user: publicUser(user) };
}

function publicUser(u) {
  return {
    id: u.id,
    aud: "authenticated",
    role: "authenticated",
    email: u.email,
    app_metadata: u.app_metadata ?? {},
    user_metadata: u.user_metadata ?? {},
    created_at: "2026-01-01T00:00:00Z",
    last_sign_in_at: u.last_sign_in_at ?? null,
  };
}

function userFromRequest(req) {
  const token = (req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const { sub, exp } = JSON.parse(Buffer.from(part, "base64url").toString());
    if (exp * 1000 < Date.now()) return null;
    return users.find((u) => u.id === sub) ?? null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- PostgREST filters
function parseValue(raw) {
  if (raw === "null") return null;
  if (raw === "true") return true;
  if (raw === "false") return false;
  return raw;
}

function compare(a, b) {
  if (a === null || a === undefined) return null;
  const na = Number(a);
  const nb = Number(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb) && b !== "") return na - nb;
  const da = Date.parse(a);
  const db_ = Date.parse(b);
  if (!Number.isNaN(da) && !Number.isNaN(db_)) return da - db_;
  return String(a).localeCompare(String(b));
}

function test(row, col, expr) {
  let neg = false;
  let e = expr;
  if (e.startsWith("not.")) {
    neg = true;
    e = e.slice(4);
  }
  const i = e.indexOf(".");
  const op = e.slice(0, i);
  const raw = e.slice(i + 1);
  // PostgREST JSON paths like meta->>email_hash.
  const v = col.includes("->>") ? row[col.split("->>")[0]]?.[col.split("->>")[1]] : row[col];
  let ok;
  switch (op) {
    case "eq": ok = v !== null && v !== undefined && String(v) === String(parseValue(raw)); break;
    case "neq": ok = v !== null && v !== undefined && String(v) !== String(parseValue(raw)); break;
    case "is": ok = parseValue(raw) === null ? v === null || v === undefined : v === parseValue(raw); break;
    case "gt": ok = compare(v, raw) !== null && compare(v, raw) > 0; break;
    case "gte": ok = compare(v, raw) !== null && compare(v, raw) >= 0; break;
    case "lt": ok = compare(v, raw) !== null && compare(v, raw) < 0; break;
    case "lte": ok = compare(v, raw) !== null && compare(v, raw) <= 0; break;
    case "ilike": {
      const re = new RegExp("^" + String(parseValue(raw)).replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[*%]/g, ".*") + "$", "i");
      ok = v !== null && v !== undefined && re.test(String(v));
      break;
    }
    case "in": {
      const list = raw.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, ""));
      ok = v !== null && v !== undefined && list.includes(String(v));
      break;
    }
    case "like":
    case "ilike": {
      const re = new RegExp(`^${raw.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/[%*]/g, ".*")}$`, op === "ilike" ? "i" : "");
      ok = v !== null && v !== undefined && re.test(String(v));
      break;
    }
    default:
      throw new Error(`mock: unsupported operator ${op}`);
  }
  return neg ? !ok : ok;
}

function splitOr(s) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (const c of s) {
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (c === "," && depth === 0) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  if (cur) out.push(cur);
  return out;
}

const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);

function filterRows(table, params) {
  let rows = db[table] ?? [];
  for (const [k, v] of params) {
    if (RESERVED.has(k)) continue;
    if (k === "or") {
      const parts = splitOr(v.replace(/^\(|\)$/g, ""));
      rows = rows.filter((r) =>
        parts.some((p) => {
          const i = p.indexOf(".");
          return test(r, p.slice(0, i), p.slice(i + 1));
        }),
      );
    } else {
      rows = rows.filter((r) => test(r, k, v));
    }
  }
  return rows;
}

// ---------------------------------------------------------------- select + embeds
function splitColumns(s) {
  return splitOr(s.replace(/\s+/g, ""));
}

function singular(t) {
  return t.endsWith("ies") ? `${t.slice(0, -3)}y` : t.replace(/s$/, "");
}

function project(row, table, select) {
  if (!select || select === "*") return { ...row };
  const out = {};
  for (const col of splitColumns(select)) {
    const m = col.match(/^(?:([a-zA-Z_]+):)?([a-zA-Z_]+)(?:![a-zA-Z_]+)?\((.*)\)$/);
    if (m) {
      const [, alias, target, inner] = m;
      const fk = `${singular(target)}_id`;
      if (fk in row) {
        const hit = (db[target] ?? []).find((t) => t.id === row[fk]);
        out[alias ?? target] = hit ? project(hit, target, inner) : null;
      } else {
        const back = `${singular(table)}_id`;
        out[alias ?? target] = (db[target] ?? []).filter((t) => t[back] === row.id).map((t) => project(t, target, inner));
      }
    } else if (col === "*") {
      Object.assign(out, row);
    } else {
      const [alias, name] = col.includes(":") ? col.split(":") : [col, col];
      out[alias] = row[name] ?? null;
    }
  }
  return out;
}

function sortRows(rows, order) {
  if (!order) return rows;
  const keys = order.split(",").map((o) => {
    const [col, ...mods] = o.split(".");
    return { col, desc: mods.includes("desc"), nullsFirst: mods.includes("nullsfirst") };
  });
  return [...rows].sort((a, b) => {
    for (const { col, desc, nullsFirst } of keys) {
      const av = a[col] ?? null;
      const bv = b[col] ?? null;
      if (av === null && bv === null) continue;
      if (av === null) return nullsFirst ? -1 : 1;
      if (bv === null) return nullsFirst ? 1 : -1;
      const c = compare(av, bv);
      if (c) return desc ? -c : c;
    }
    return 0;
  });
}

// ---------------------------------------------------------------- CRM editing
// Team access (db/migrations/0022): the rules the app relies on; the full set is tested in SQL.
function teamAccess(fn, args, res) {
  const fail = (message) => send(res, 400, { code: "P0001", message, details: null, hint: null });
  const members = (db.team_members ??= []);
  const grants = (db.team_permissions ??= []);
  const me = members.find((t) => t.user_id === args.uid && t.active !== false);
  const allowed = me && (me.is_super_admin || grants.some((g) => g.member_id === me.id && g.permission_key === "admins.manage"));
  if (!allowed) return fail("not_allowed: you need the admins.manage permission to manage team access");
  const setPerms = (id, perms) => {
    const m = members.find((t) => t.id === id);
    if (!m) return "not_found: this team member no longer exists";
    if (m.is_super_admin) return "invalid: the super admin always has every permission";
    if (m.id === me.id && !perms.includes("admins.manage")) return "invalid: you cannot take away your own permission to manage the team";
    db.team_permissions = grants.filter((g) => g.member_id !== id).concat(perms.map((k) => ({ member_id: id, permission_key: k, granted_by: me.id, granted_at: new Date().toISOString() })));
    return null;
  };
  if (fn === "team_set_permissions") {
    const err = setPerms(args.p_member, args.p_perms ?? []);
    return err ? fail(err) : send(res, 200, null);
  }
  if (fn === "team_set_active") {
    const m = members.find((t) => t.id === args.p_member);
    if (!m) return fail("not_found: this team member no longer exists");
    if (m.is_super_admin) return fail("invalid: the super admin cannot be switched off");
    if (m.id === me.id) return fail("invalid: you cannot switch off your own login");
    m.active = !!args.p_active;
    const u = (db.app_users ?? []).find((x) => x.id === m.user_id);
    if (u) u.active = !!args.p_active;
    return send(res, 200, null);
  }
  if (fn === "team_add_member") {
    if (members.some((t) => t.user_id === args.p_user)) return fail("invalid: this login already belongs to someone on the team");
    let id = args.p_link;
    if (id != null) {
      const m = members.find((t) => t.id === id);
      if (!m) return fail("not_found: this team member no longer exists");
      if (m.user_id) return fail(`invalid: ${m.display_name} already has a login`);
      Object.assign(m, { user_id: args.p_user, active: true });
    } else {
      const name = String(args.p_name ?? "").trim();
      if (members.some((t) => t.display_name.toLowerCase() === name.toLowerCase())) return fail(`invalid: there is already a team member called ${name}; pick them under "Link to" instead`);
      id = nextId++;
      members.push({ id, display_name: name, active: true, owns_startups: false, user_id: args.p_user, is_super_admin: false });
    }
    const err = setPerms(id, args.p_perms ?? []);
    return err ? fail(err) : send(res, 200, id);
  }
  return fail(`mock: no team function ${fn}`);
}

function crmEdit(fn, args, res) {
  const fail = (message) => send(res, 400, { code: "P0001", message, details: null, hint: null });
  const cfg = (k) => (db.app_config ?? []).find((c) => c.key === k);
  if (cfg("crm_editing")?.value !== true) return fail("editing_off: editing in the CRM is not switched on yet; make the change in the Pilot sheet");
  const member = (db.team_members ?? []).find((t) => t.user_id === args.uid);
  if (!member?.is_super_admin) return fail("not_allowed: you need the records.edit permission for this change");
  const now = new Date().toISOString();
  const audit = (table, rowId, before, after) =>
    (db.audit_log ??= []).push({ id: nextId++, table_name: table, row_id: String(rowId), op: "update", changed_by: `user:${args.uid}`, changed_at: now, old_row: before, new_row: { ...after } });
  const conflict = () => fail(`conflict: changed by someone else at ${new Date().toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" })} IST; reload and try again`);
  // Email templates (db/migrations/0025): the rules are checked by the app first (templateProblem).
  if (fn === "crm_set_template") {
    const t = (db.email_templates ?? []).find((x) => x.key === args.p_key);
    if (!t) return fail(`not_found: template ${args.p_key}`);
    if (t.version !== args.p_version) return conflict();
    const before = { subject: t.subject, body_html: t.body_html };
    if (!String(args.p_key).startsWith("COLD_")) t.subject = String(args.p_subject ?? "").trim();
    t.body_html = String(args.p_body ?? "").replace(/\r\n/g, "\n").trimEnd();
    t.version += 1;
    t.updated_at = now;
    audit("email_templates", t.key, before, { subject: t.subject, body_html: t.body_html });
    return send(res, 200, t);
  }
  if (fn === "crm_onboard_startup") {
    const p = args.p ?? {};
    const key = (n) => String(n ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
    if ((db.startups ?? []).some((x) => key(x.name) === key(p.name))) return fail(`invalid: a startup called ${p.name} already exists`);
    if ((db.startup_contacts ?? []).some((c) => c.email === p.founder_email)) {
      return fail(`invalid: ${p.founder_email} is already a founder email for another startup; founders sign in with it, so it must be unique`);
    }
    const owner = (db.team_members ?? []).find((t) => t.id === p.owner_id);
    const id = nextId++;
    db.startups.push({
      id, name: p.name, sector: p.sector, stage: p.stage, bucket: p.desk === "ANGEL" ? "A" : "C", owner_id: p.owner_id, owner_name: owner?.display_name ?? null,
      status: "live", lifecycle_status: "onboarding", raise_inr_cr: p.raise_cr, ask_as_written: `INR ${p.raise_cr} Cr`, revenue_note: p.revenue,
      desk: p.desk, pause_reason: null, notes: null, version: 1, created_at: now, updated_at: now,
    });
    (db.startup_contacts ??= []).push({ id: nextId++, startup_id: id, email: p.founder_email, founder_name: p.founder_name, phone: p.founder_phone, is_primary: true, source: "crm" });
    return send(res, 200, { startup_id: id, name: p.name });
  }
  // Drafts of a new startup (db/migrations/0021): only what the app relies on.
  if (fn === "crm_save_startup_draft") {
    const drafts = (db.startup_drafts ??= []);
    const data = args.p_data ?? {};
    const filled = Object.entries(data).some(([k, v]) => k !== "geography" && (Array.isArray(v) ? v.length > 0 : String(v ?? "").trim() !== ""));
    if (!filled) return fail("invalid: fill in at least one field before saving a draft");
    if (args.p_id == null) {
      const d = { id: nextId++, data, step: args.p_step ?? 0, version: 1, created_by: args.uid, updated_by: args.uid, created_at: now, updated_at: now, finished_at: null, discarded_at: null, startup_id: null };
      drafts.push(d);
      return send(res, 200, { id: d.id, version: d.version, updated_at: d.updated_at });
    }
    const d = drafts.find((x) => x.id === args.p_id);
    if (!d) return fail("not_found: this draft no longer exists");
    if (d.finished_at) return fail("invalid: this draft was already used to create the startup; find it in the startups list");
    if (d.discarded_at) return fail("invalid: someone discarded this draft");
    if (d.version !== args.p_version) {
      const who = (db.team_members ?? []).find((t) => t.user_id === d.updated_by)?.display_name ?? "someone else";
      return fail(`conflict: ${who} saved this draft at ${d.updated_at}; reload and try again`);
    }
    Object.assign(d, { data, step: args.p_step ?? 0, version: d.version + 1, updated_by: args.uid, updated_at: now });
    return send(res, 200, { id: d.id, version: d.version, updated_at: d.updated_at });
  }
  if (fn === "crm_discard_startup_draft" || fn === "crm_finish_startup_draft") {
    const d = (db.startup_drafts ?? []).find((x) => x.id === args.p_id && !x.finished_at && !x.discarded_at);
    if (fn === "crm_discard_startup_draft") {
      if (!d) return fail("not_found: this draft no longer exists");
      if (d.version !== args.p_version) return conflict();
      Object.assign(d, { discarded_at: now, updated_by: args.uid, updated_at: now, version: d.version + 1 });
    } else if (d) {
      Object.assign(d, { finished_at: now, startup_id: args.p_startup, updated_by: args.uid, updated_at: now, version: d.version + 1 });
    }
    return send(res, 200, null);
  }
  if (fn === "crm_set_setting") {
    const row = cfg(args.p_key);
    const rule = (db.setting_rules ?? []).find((r) => r.key === args.p_key);
    if (!row || !rule) return fail(`unknown_setting: ${args.p_key} cannot be changed in the CRM`);
    if (args.p_expected && row.updated_at !== args.p_expected) return conflict();
    if (rule.kind === "int" && (args.p_value < rule.min_value || args.p_value > rule.max_value)) {
      return fail(`invalid: ${rule.label} must be a whole number from ${rule.min_value} to ${rule.max_value}`);
    }
    const before = { ...row };
    Object.assign(row, { value: args.p_value, updated_at: now, updated_by: args.uid });
    audit("app_config", row.key, before, row);
    return send(res, 200, row);
  }
  const table = { crm_update_startup: "startups", crm_update_investor: "investors", crm_update_deal: "deals" }[fn];
  if (!table) return send(res, 404, { code: "PGRST202", message: `Could not find the function public.${fn}` });
  const row = (db[table] ?? []).find((r) => (table === "deals" ? r.deal_code === args.p_code : r.id === args.p_id));
  if (!row) return fail(`not_found: ${table}`);
  if ((row.version ?? 1) !== args.p_version) return conflict();
  const c = args.p_changes ?? {};
  if ((c.lifecycle_status === "paused" || c.is_paused === true) && !String(c.pause_reason ?? row.pause_reason ?? "").trim()) {
    return fail(`invalid: give a reason when pausing a ${table === "deals" ? "deal" : "startup"}`);
  }
  const before = { ...row };
  // The deck link is kept in startup_decks, with its own history entry (migration 0018).
  const { deck_link: deckLink, ...own } = c;
  Object.assign(row, own, { version: (row.version ?? 1) + 1, updated_at: now });
  if (deckLink !== undefined) {
    const deck = (db.startup_decks ?? []).find((d) => d.startup_id === row.id);
    audit(table, row.id, { deck_link: deck?.deck_link ?? null }, { deck_link: deckLink });
    if (deck) Object.assign(deck, { deck_link: deckLink, resolved_url: null, drive_file_id: null, link_kind: "external" });
    else (db.startup_decks ??= []).push({ id: nextId++, startup_id: row.id, sheet_name: row.name, deck_link: deckLink, resolved_url: null, drive_file_id: null, link_kind: "external", synced_at: now, created_at: now });
  }
  if (c.lifecycle_status === "active" || c.is_paused === false) row.pause_reason = c.pause_reason ?? null;
  // As migration 0028: a change of stage sets the portal status as SYNC-BOOK would.
  if (table === "startups" && c.lifecycle_status !== undefined && c.lifecycle_status !== before.lifecycle_status) {
    row.status = c.lifecycle_status === "active" ? "live" : "blocked";
  }
  if (table === "deals") {
    // The board is a view of the deal: keep it in step.
    const b = (db.deal_board ?? []).find((x) => x.deal_code === row.deal_code);
    if (b) Object.assign(b, { next_action: row.next_action ?? b.next_action, next_due: row.next_due ?? b.next_due, is_paused: !!row.is_paused });
  }
  audit(table, row.id, before, row);
  // A made-up rule, so a test can see the warning about the ready-made email text.
  return send(res, 200, { ...row, ...(deckLink !== undefined ? { email_text_differs: deckLink.includes("no-email-text") } : {}) });
}

// ---------------------------------------------------------------- PostgREST handler
function rest(req, url, body, res) {
  const table = decodeURIComponent(url.pathname.split("/")[3]);
  if (failingTables.has(table)) return send(res, 500, { code: "XX000", message: "test failure" });
  const params = [...url.searchParams.entries()];
  const select = url.searchParams.get("select");
  const prefer = req.headers.prefer ?? "";
  const accept = req.headers.accept ?? "";

  // Database functions the app calls with .rpc(). Only deal_board (the CRM board) for now: its rows
  // live in db.deal_board and take the usual filters, paging and count.
  if (table === "rpc") {
    const fn = decodeURIComponent(url.pathname.split("/")[4] ?? "");
    const args = body && !Array.isArray(body) ? body : {};
    // The shared number functions, worked out from the fake deal_board rows.
    if (fn === "startup_summary" || fn === "investor_summary") {
      const key = fn === "startup_summary" ? "startup_id" : "investor_id";
      const id = Number(fn === "startup_summary" ? args.sid : args.iid);
      const deals = (db.deal_board ?? []).filter((d) => d[key] === id);
      const other = fn === "startup_summary" ? "investor_id" : "startup_id";
      return send(res, 200, {
        [key]: id, ...(fn === "startup_summary" ? { view: args.view ?? "team", investors_shared_with: new Set(deals.map((d) => d[other])).size } : { startups_shared: new Set(deals.map((d) => d[other])).size }),
        active_deals: deals.filter((d) => d.is_active).length, replies: deals.filter((d) => d.replied).length,
        scheduled_meetings: 0, meetings_held: 0, second_meetings: 0, as_of: new Date().toISOString(),
      });
    }
    if (fn === "public_home_figures") {
      // As migration 0027, without the sheet copy's cold cell: active, not-cold investors; live startups but the demo.
      const demo = new Set((db.startup_contacts ?? []).filter((c) => c.source === "demo-seed").map((c) => c.startup_id));
      return send(res, 200, {
        warm_investors: (db.investors ?? []).filter((v) => v.status === "active" && !v.cold).length,
        live_startups: (db.startups ?? []).filter((s) => s.status === "live" && !demo.has(s.id)).length,
      });
    }
    if (fn === "daily_report") {
      return send(res, 200, (db.daily_report ?? []).filter((r) => r.on_day === args.on_day).map(({ on_day: _d, ...r }) => r));
    }
    // CRM editing (db/migrations/0009): the checks people see. The real rules are tested in SQL
    // (db/tests/crm_edit_checks.sql); this only answers like the database does.
    if (fn === "founder_investor_email") {
      // As migration 0024: the startup's cells from the sheet copy and the sender's templates.
      const row = (db.sheet_startups ?? []).find((r) => r.startup_id === Number(args.p_startup_id));
      if (!row) return send(res, 200, { startup: null, templates: {} });
      const keys = ["INITIAL", "FU1", "FU2", "FU3", "COLD_INITIAL", "COLD_FU1", "COLD_FU2", "COLD_FU3"];
      const templates = Object.fromEntries(db.email_templates.filter((t) => keys.includes(t.key)).map((t) => [t.key, { subject: t.subject, body: t.body_html }]));
      return send(res, 200, { startup: row.cells, templates });
    }
    if (fn.startsWith("crm_")) return crmEdit(fn, args, res);
  if (fn.startsWith("team_")) return teamAccess(fn, args, res);
    if (fn !== "deal_board") return send(res, 404, { code: "PGRST202", message: `Could not find the function public.${fn}` });
    const rows = sortRows(filterRows("deal_board", params), url.searchParams.get("order"))
      .filter((r) => (args.owner == null || r.owner_id === args.owner) && (!args.only_active || r.is_active));
    const off = Number(url.searchParams.get("offset") ?? 0);
    const lim = url.searchParams.get("limit");
    const page = lim === null ? rows.slice(off) : rows.slice(off, off + Number(lim));
    const headers = prefer.includes("count=exact") ? { "content-range": `${page.length ? `${off}-${off + page.length - 1}` : "*"}/${rows.length}` } : {};
    if (accept.includes("vnd.pgrst.object")) {
      if (page.length !== 1) return send(res, 406, { code: "PGRST116", message: `JSON object requested, ${page.length} rows returned`, details: "", hint: null });
      return send(res, 200, page[0], headers);
    }
    return send(res, 200, page.map((r) => project(r, "deal_board", select)), headers);
  }

  if (!(table in db)) {
    return send(res, 404, { code: "PGRST205", message: `Could not find the table 'public.${table}' in the schema cache` });
  }

  const reply = (rows, status, total) => {
    const headers = {};
    if (prefer.includes("count=exact")) {
      headers["content-range"] = `${rows.length ? `0-${rows.length - 1}` : "*"}/${total ?? rows.length}`;
    }
    if (req.method === "HEAD") return send(res, 200, null, headers);
    if (accept.includes("vnd.pgrst.object")) {
      if (rows.length !== 1) {
        return send(res, 406, { code: "PGRST116", message: `JSON object requested, ${rows.length} rows returned`, details: "", hint: null }, headers);
      }
      return send(res, status, rows[0], headers);
    }
    return send(res, status, rows, headers);
  };

  if (req.method === "GET" || req.method === "HEAD") {
    const filtered = sortRows(filterRows(table, params), url.searchParams.get("order"));
    const off = Number(url.searchParams.get("offset") ?? 0);
    const lim = url.searchParams.get("limit");
    const page = lim === null ? filtered.slice(off) : filtered.slice(off, off + Number(lim));
    return reply(page.map((r) => project(r, table, select)), 200, filtered.length);
  }

  if (req.method === "POST") {
    const incoming = Array.isArray(body) ? body : [body];
    const conflict = url.searchParams.get("on_conflict")?.split(",");
    const merge = prefer.includes("resolution=merge-duplicates");
    const ignore = prefer.includes("resolution=ignore-duplicates");
    const saved = incoming.map((raw) => {
      if ((merge || ignore) && conflict) {
        const hit = db[table].find((r) => conflict.every((c) => String(r[c]) === String(raw[c])));
        if (hit) return ignore ? hit : Object.assign(hit, raw);
      }
      const row = { id: raw.id ?? nextId++, created_at: new Date().toISOString(), ...(table === "portal_activity" ? { at: new Date().toISOString() } : {}), ...raw };
      db[table].push(row);
      return row;
    });
    return prefer.includes("return=representation") ? reply(saved.map((r) => project(r, table, select)), 201) : send(res, 201, null);
  }

  if (req.method === "PATCH") {
    const hit = filterRows(table, params);
    hit.forEach((r) => Object.assign(r, body));
    return prefer.includes("return=representation") ? reply(hit.map((r) => project(r, table, select)), 200) : send(res, 204, null);
  }

  if (req.method === "DELETE") {
    const hit = new Set(filterRows(table, params));
    db[table] = db[table].filter((r) => !hit.has(r));
    return prefer.includes("return=representation") ? reply([...hit].map((r) => project(r, table, select)), 200) : send(res, 204, null);
  }

  return send(res, 405, { message: "method not allowed" });
}

// ---------------------------------------------------------------- Auth handler
function auth(req, url, body, res) {
  const path = url.pathname.replace("/auth/v1", "");

  if (path === "/health") return send(res, 200, { name: "GoTrue" });

  // Stand-in for "Continue with Google": a tiny account chooser, then a PKCE code.
  if (path === "/authorize" && req.method === "GET") {
    const redirect = url.searchParams.get("redirect_to") ?? "";
    const hint = url.searchParams.get("login_hint");
    const accounts = [...new Set([hint, ...Object.values(GOOGLE)].filter(Boolean))];
    const link = (email) => {
      const code = randomUUID();
      oauthCodes.set(code, String(email).toLowerCase());
      const to = new URL(redirect);
      to.searchParams.set("code", code);
      return to.toString();
    };
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const label = { [GOOGLE.investor]: "Investor with portal access", [GOOGLE.noAccess]: "Investor whose access isn't open yet", [GOOGLE.stranger]: "Not on Sidana's investor list" };
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in with Google (test)</title>
<style>
  *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f0f4f9;font-family:Roboto,Arial,sans-serif;color:#1f1f1f;padding:16px}
  .card{width:100%;max-width:448px;background:#fff;border-radius:28px;padding:36px 32px 28px}
  .g{display:flex;gap:2px;font-size:22px;font-weight:500;margin-bottom:20px}
  h1{font-size:28px;font-weight:400;margin:0 0 6px}.sub{margin:0 0 22px;color:#444}
  ul{list-style:none;margin:0;padding:0;border-top:1px solid #e3e3e3}li a{display:flex;gap:14px;align-items:center;padding:14px 4px;border-bottom:1px solid #e3e3e3;text-decoration:none;color:inherit}
  li a:hover{background:#f6f9fe}.av{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:500;flex:none}
  .em{font-size:14px}.nm{font-size:12px;color:#5f6368;margin-top:2px}
  .note{margin-top:22px;padding:12px 14px;border-radius:12px;background:#fff8e1;color:#5d4200;font-size:13px;line-height:1.45}
</style></head><body><main class="card">
  <div class="g" aria-label="Google"><span style="color:#4285f4">G</span><span style="color:#ea4335">o</span><span style="color:#fbbc05">o</span><span style="color:#4285f4">g</span><span style="color:#34a853">l</span><span style="color:#ea4335">e</span></div>
  <h1>Choose an account</h1><p class="sub">to continue to Sidana Ventures Investor Portal</p>
  <ul>${accounts
    .map((e, i) => `<li><a href="${esc(link(e))}"><span class="av" style="background:${["#1a73e8", "#188038", "#e8710a"][i % 3]}">${esc(e[0].toUpperCase())}</span><span><div class="em">${esc(e)}</div><div class="nm">${esc(label[e] ?? "Test account")}</div></span></a></li>`)
    .join("")}</ul>
  <p class="note"><b>Test page.</b> This stands in for Google's account chooser on the local test setup only. In production, investors see Google's real sign-in.</p>
</main></body></html>`;
    res.writeHead(200, { "content-type": "text/html" });
    return res.end(html);
  }

  if (path === "/token" && req.method === "POST") {
    const grant = url.searchParams.get("grant_type");
    if (grant === "pkce") {
      const email = oauthCodes.get(body.auth_code);
      if (!email) return send(res, 400, { code: 400, error_code: "bad_code_verifier", msg: "invalid flow state" });
      oauthCodes.delete(body.auth_code);
      let user = users.find((u) => u.email === email);
      if (!user) {
        user = { id: randomUUID(), email, password: randomUUID(), app_metadata: { provider: "google" }, user_metadata: { full_name: email.split("@")[0] } };
        users.push(user);
      }
      return send(res, 200, sessionFor(user));
    }
    if (grant === "password") {
      const user = users.find((u) => u.email === String(body.email).toLowerCase() && u.password === body.password);
      if (!user) return send(res, 400, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" });
      user.last_sign_in_at = new Date().toISOString();
      return send(res, 200, sessionFor(user));
    }
    if (grant === "refresh_token") {
      const user = users.find((u) => u.id === sessions.get(body.refresh_token));
      if (!user) return send(res, 400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" });
      return send(res, 200, sessionFor(user));
    }
  }

  if (path === "/user") {
    const user = userFromRequest(req);
    if (!user) return send(res, 401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    if (req.method === "PUT") {
      if (body.password) user.password = body.password;
      if (body.data) user.user_metadata = { ...user.user_metadata, ...body.data };
    }
    return send(res, 200, publicUser(user));
  }

  if (path === "/logout") return send(res, 204, null);

  // admin.generateLink: a one-time recovery token; nothing is emailed.
  if (path === "/admin/generate_link" && req.method === "POST") {
    const user = users.find((u) => u.email === String(body.email).toLowerCase());
    if (!user) return send(res, 404, { code: 404, error_code: "user_not_found", msg: "User not found" });
    const hashed = randomUUID().replace(/-/g, "");
    recoveryTokens.set(hashed, user.id);
    return send(res, 200, {
      ...publicUser(user),
      action_link: `http://localhost:${PORT}/auth/v1/verify?token=${hashed}&type=recovery`,
      email_otp: "000000",
      hashed_token: hashed,
      redirect_to: "",
      verification_type: "recovery",
    });
  }
  // verifyOtp({ token_hash, type: "recovery" }) -> a session; each token works once.
  if (path === "/verify" && req.method === "POST") {
    const userId = recoveryTokens.get(body.token_hash);
    const user = users.find((u) => u.id === userId);
    if (!user || body.type !== "recovery") {
      return send(res, 403, { code: 403, error_code: "otp_expired", msg: "Email link is invalid or has expired" });
    }
    recoveryTokens.delete(body.token_hash);
    return send(res, 200, sessionFor(user));
  }
  if (path === "/recover") {
    webhooks.push({ kind: "password-recovery", email: body.email });
    return send(res, 200, {});
  }

  // Creating a login (CRM onboarding).
  if (path === "/admin/users" && req.method === "POST") {
    const email = String(body.email ?? "").toLowerCase();
    if (users.some((u) => u.email === email)) return send(res, 422, { code: 422, error_code: "email_exists", msg: "A user with this email address has already been registered" });
    const user = { id: randomUUID(), email, password: body.password, app_metadata: body.app_metadata ?? {}, user_metadata: body.user_metadata ?? {} };
    users.push(user);
    return send(res, 200, publicUser(user));
  }

  const adminUser = path.match(/^\/admin\/users\/([^/]+)$/);
  if (adminUser) {
    const user = users.find((u) => u.id === adminUser[1]);
    if (!user) return send(res, 404, { code: 404, msg: "User not found" });
    if (req.method === "DELETE") {
      users = users.filter((u) => u !== user);
      return send(res, 200, {});
    }
    if (req.method === "PUT") {
      if (body.password) user.password = body.password;
      if (body.app_metadata) user.app_metadata = body.app_metadata;
      if (body.user_metadata) user.user_metadata = body.user_metadata;
    }
    return send(res, 200, publicUser(user));
  }
  if (path === "/admin/users" && req.method === "GET") {
    return send(res, 200, { users: users.map(publicUser), aud: "authenticated" });
  }

  return send(res, 404, { msg: `mock auth: no route for ${req.method} ${path}` });
}

// ---------------------------------------------------------------- Storage handler
function storage(req, url, rawBody, res) {
  const path = decodeURIComponent(url.pathname.replace("/storage/v1/object/", ""));
  if (req.method === "DELETE") {
    const bucket = path.replace(/\/$/, "");
    const prefixes = JSON.parse(rawBody.toString() || "{}").prefixes ?? [];
    prefixes.forEach((p) => files.delete(`${bucket}/${p}`));
    return send(res, 200, prefixes.map((name) => ({ name })));
  }
  if (req.method === "POST" || req.method === "PUT") {
    let bytes = rawBody;
    let contentType = req.headers["content-type"] ?? "application/octet-stream";
    // supabase-js sends Blob/File uploads as multipart form data.
    const boundary = contentType.match(/boundary=(.+)$/)?.[1];
    if (boundary) {
      const start = rawBody.indexOf("\r\n\r\n", rawBody.indexOf(`name=""`)) + 4;
      const end = rawBody.indexOf(`\r\n--${boundary}`, start);
      const head = rawBody.subarray(0, start).toString();
      bytes = rawBody.subarray(start, end);
      contentType = head.match(/Content-Type:\s*([^\r\n]+)/i)?.[1] ?? contentType;
    }
    files.set(path, { bytes, contentType });
    return send(res, 200, { Key: path, Id: randomUUID() });
  }
  if (req.method === "GET") {
    const f = files.get(path);
    if (!f) return send(res, 404, { statusCode: "404", error: "not_found", message: "Object not found" });
    res.writeHead(200, { "content-type": f.contentType });
    return res.end(f.bytes);
  }
  return send(res, 405, {});
}

// ---------------------------------------------------------------- n8n webhooks
function n8n(url, body, res) {
  const name = url.pathname.split("/").pop();
  webhooks.push({ kind: name, body });
  if (body.secret !== WEBHOOK_SECRET) return send(res, 401, { ok: false, error: "bad secret" });

  if (failing.has(name)) return send(res, 404, { code: 404, message: "The workflow must be active" });

  if (name === "broadcast") {
    // What the real ADMIN-BROADCAST does: mark each recipient and the broadcast as sent.
    for (const m of body.messages ?? []) {
      const r = db.email_broadcast_recipients.find((x) => x.id === m.recipient_id);
      if (r) Object.assign(r, { status: "sent", sent_at: new Date().toISOString() });
    }
    const b = db.email_broadcasts.find((x) => x.id === body.broadcast_id);
    if (b) Object.assign(b, { status: "sent", sent_count: body.messages?.length ?? 0 });
    return send(res, 200, { ok: true, accepted: body.messages?.length ?? 0 });
  }

  if (name === "contacts-sync") {
    db.contact_sync_runs.push({
      id: nextId++,
      ran_at: new Date().toISOString(),
      rows_read: db.startup_contacts.length,
      matched_startups: new Set(db.startup_contacts.map((c) => c.startup_id)).size,
      emails: db.startup_contacts.length,
      unmatched: [],
    });
    return send(res, 200, {
      ok: true,
      matched_startups: new Set(db.startup_contacts.map((c) => c.startup_id)).size,
      emails: db.startup_contacts.length,
      rows_read: db.startup_contacts.length,
    });
  }

  if (name === "founder-writeback") {
    // PORTAL-FOUNDER-WRITEBACK: the e2e test checks what would reach STARTUPS / STARTUP_PROFILE.
    (db.founder_writebacks ??= []).push({ at: new Date().toISOString(), ...body, secret: undefined });
    return send(res, 200, { ok: true, cells: 1, changes: ["mock"] });
  }

  if (name === "thesis-writeback") {
    // PORTAL-THESIS-WRITEBACK: the e2e test checks what would reach INVESTOR_CRITERIA.
    (db.thesis_writebacks ??= []).push({ at: new Date().toISOString(), ...body, secret: undefined });
    return send(res, 200, { ok: true, cells: 1, changes: ["mock"] });
  }

  if (name === "portal-meet-create") {
    // What PORTAL-MEET-CREATE returns once Google Calendar has created the event.
    const id = randomUUID().slice(0, 8);
    return send(res, 200, { event_id: `evt-${id}`, ical_uid: `evt-${id}@google.com`, meet_link: `https://meet.google.com/mock-${id}`, start: body.start });
  }

  return send(res, 404, { ok: false, error: `no mock webhook ${name}` });
}

// ---------------------------------------------------------------- HTTP plumbing
function send(res, status, payload, headers = {}) {
  const body = payload === null || payload === undefined ? "" : JSON.stringify(payload);
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(body);
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS",
  "access-control-expose-headers": "content-range",
};

const requestLog = [];

createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    Object.entries(CORS).forEach(([k, v]) => res.setHeader(k, v));
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      return res.end();
    }
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const raw = Buffer.concat(chunks);
    let body = {};
    if ((req.headers["content-type"] ?? "").includes("json") && raw.length) {
      try {
        body = JSON.parse(raw.toString());
      } catch {
        return send(res, 400, { message: "bad json" });
      }
    }
    try {
      if (url.pathname === "/__health") return send(res, 200, { ok: true });
      if (url.pathname === "/__reset") {
        reset();
        return send(res, 200, { ok: true });
      }
      if (url.pathname === "/__fail") {
        const name = url.searchParams.get("webhook");
        const table = url.searchParams.get("table");
        const set = table ? failingTables : failing;
        if (url.searchParams.get("on") === "1") set.add(table ?? name);
        else set.delete(table ?? name);
        return send(res, 200, { failing: [...failing], failingTables: [...failingTables] });
      }
      // Test-only call counter: GET /__requests lists every Supabase/n8n call since the last ?reset=1.
      if (url.pathname === "/__requests") {
        const out = [...requestLog];
        if (url.searchParams.get("reset") === "1") requestLog.length = 0;
        return send(res, 200, out);
      }
      if (/^\/(rest|auth|storage)\/v1\/|^\/webhook\//.test(url.pathname)) {
        requestLog.push(`${req.method} ${url.pathname.replace(/^\/rest\/v1\//, "")}`);
      }
      if (url.pathname === "/__config") {
        const row = (db.app_config ?? []).find((c) => c.key === url.searchParams.get("key"));
        if (row) Object.assign(row, { value: JSON.parse(url.searchParams.get("value") ?? "null"), updated_at: new Date().toISOString() });
        return send(res, 200, row ?? null);
      }
      if (url.pathname === "/__state") return send(res, 200, db[url.searchParams.get("table")] ?? null);
      if (url.pathname === "/__webhooks") return send(res, 200, webhooks);
      if (url.pathname === "/__users") {
        return send(res, 200, users.map((u) => ({ id: u.id, email: u.email, password: u.password, app_metadata: u.app_metadata })));
      }
      if (url.pathname.startsWith("/rest/v1/")) return rest(req, url, body, res);
      if (url.pathname.startsWith("/auth/v1/")) return auth(req, url, body, res);
      if (url.pathname.startsWith("/storage/v1/object/")) return storage(req, url, raw, res);
      if (url.pathname.startsWith("/webhook/")) return n8n(url, body, res);
      return send(res, 404, { message: `mock: no route for ${url.pathname}` });
    } catch (e) {
      return send(res, 500, { message: String(e?.message ?? e) });
    }
  });
}).listen(PORT, () => console.log(`mock supabase + n8n on :${PORT}`));

// ---------------------------------------------------------------- SMTP sink
// Just enough SMTP for nodemailer: EHLO, AUTH, MAIL, RCPT, DATA, QUIT.
const SMTP_PORT = Number(process.env.MOCK_SMTP_PORT ?? 4330);
createTcpServer((sock) => {
  let buf = "";
  let inData = false;
  let authStep = 0;
  let mail = { from: "", to: [], data: "" };
  const say = (line) => sock.write(`${line}\r\n`);
  say("220 mock-smtp ready");
  sock.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    let i;
    while ((i = buf.indexOf("\r\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 2);
      if (inData) {
        if (line === ".") {
          inData = false;
          webhooks.push({ kind: "mail", from: mail.from, to: mail.to, data: mail.data });
          mail = { from: "", to: [], data: "" };
          say("250 queued");
        } else {
          mail.data += `${line.startsWith("..") ? line.slice(1) : line}\n`;
        }
        continue;
      }
      if (authStep === 1) { authStep = 2; say("334 UGFzc3dvcmQ6"); continue; }
      if (authStep === 2) { authStep = 0; say("235 ok"); continue; }
      const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === "EHLO" || cmd === "HELO") { say("250-mock-smtp"); say("250-AUTH PLAIN LOGIN"); say("250 8BITMIME"); }
      else if (/^AUTH PLAIN/i.test(line)) say("235 ok");
      else if (/^AUTH LOGIN/i.test(line)) { authStep = 1; say("334 VXNlcm5hbWU6"); }
      else if (cmd === "MAIL") { mail.from = line.replace(/^MAIL FROM:\s*/i, "").replace(/[<>]/g, "").split(" ")[0]; say("250 ok"); }
      else if (cmd === "RCPT") { mail.to.push(line.replace(/^RCPT TO:\s*/i, "").replace(/[<>]/g, "").split(" ")[0]); say("250 ok"); }
      else if (cmd === "DATA") { inData = true; say("354 end with ."); }
      else if (cmd === "QUIT") { say("221 bye"); sock.end(); }
      else say("250 ok");
    }
  });
  sock.on("error", () => {});
}).listen(SMTP_PORT, () => console.log(`mock smtp on :${SMTP_PORT}`));
