// Reads the Pilot sheet (read-only) and writes one snapshot file: a JSON line per sheet row.
//
//   node fetch-sheet.mjs <service-account-key.json> <out.ndjson>
//   node fetch-sheet.mjs --n8n <out.ndjson>      (SHEET_EXPORT_URL and SHEET_EXPORT_KEY in the env)
//
// Two ways to reach Google, same output:
// - a service account with the spreadsheets.readonly scope (Node's own fetch and crypto sign the token);
// - our n8n "Pilot sheet export" webhook, which uses n8n's existing Google login. It only reads the
//   Pilot sheet, needs a key only the server holds, and saves no data in n8n. Used because the
//   Google organization blocks service account keys. It reads each tab in row blocks.
// Two reads per tab: what people see (FORMATTED_VALUE) and the underlying values.

import { createHash, createSign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const SHEET_ID = process.env.PILOT_SHEET_ID ?? "1hTpvAl-fj8ON4MiiWVgc478QCdWVcwEe-2dI3sLiGq4";
const TABS = (process.env.LOADER_TABS ??
  "CONFIG,STARTUPS,STARTUP_PROFILE,INVESTORS,INVESTOR_CRITERIA,PIPELINE,Founders Info,TEMPLATES").split(",");

const viaN8n = process.argv[2] === "--n8n";
const [keyPath, outPath] = viaN8n ? [null, process.argv[3]] : process.argv.slice(2);
if ((!viaN8n && !keyPath) || !outPath) {
  console.error("usage: node fetch-sheet.mjs <key.json> <out.ndjson>  |  node fetch-sheet.mjs --n8n <out.ndjson>");
  process.exit(2);
}
const key = viaN8n ? null : JSON.parse(readFileSync(keyPath, "utf8"));
const N8N_URL = process.env.SHEET_EXPORT_URL;
const N8N_KEY = process.env.SHEET_EXPORT_KEY;
if (viaN8n && (!N8N_URL || !N8N_KEY)) {
  console.error("SHEET_EXPORT_URL and SHEET_EXPORT_KEY must be set for --n8n");
  process.exit(2);
}

const b64url = (b) => Buffer.from(b).toString("base64url");

async function token() {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: key.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
    aud: key.token_uri,
    iat: now,
    exp: now + 3000,
  }));
  const sig = createSign("RSA-SHA256").update(`${head}.${claim}`).sign(key.private_key, "base64url");
  const res = await fetch(key.token_uri, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${head}.${claim}.${sig}`,
    }),
  });
  if (!res.ok) throw new Error(`Google sign-in failed: HTTP ${res.status} ${await res.text()}`);
  return (await res.json()).access_token;
}

async function get(url, bearer) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { authorization: `Bearer ${bearer}` } });
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await new Promise((r) => setTimeout(r, attempt * 5000));
      continue;
    }
    throw new Error(`Sheets API HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

async function retry(label, fn) {
  for (let attempt = 1; ; attempt++) {
    const res = await fn();
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await new Promise((r) => setTimeout(r, attempt * 5000));
      continue;
    }
    throw new Error(`${label} HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

const n8n = (body) =>
  retry("n8n sheet export", () => fetch(N8N_URL, {
    method: "POST",
    headers: { "content-type": "application/json", "x-sv-key": N8N_KEY },
    body: JSON.stringify(body),
  }));

let shown, under, meta;
if (viaN8n) {
  // Same result as one whole-tab read: rows are read in blocks and joined. Google leaves out
  // empty rows only at the end of a block, so every block but the last is padded back to size.
  const BLOCK = 2500;
  meta = await n8n({ op: "meta" });
  const rowCount = Object.fromEntries(meta.sheets.map((s) => [s.properties.title, s.properties.gridProperties.rowCount]));
  const readTab = async (tab, render) => {
    const all = [];
    for (let from = 1; from <= rowCount[tab]; from += BLOCK) {
      const to = Math.min(from + BLOCK - 1, rowCount[tab]);
      const got = (await n8n({ tab, from, to, render })).valueRanges?.[0]?.values ?? [];
      if (to < rowCount[tab]) while (got.length < BLOCK) got.push([]);
      all.push(...got);
    }
    return { values: all };
  };
  const missing = TABS.filter((t) => !(t in rowCount));
  if (missing.length) throw new Error(`tabs not found in the sheet: ${missing.join(", ")}`);
  shown = { valueRanges: [] };
  under = { valueRanges: [] };
  for (const tab of TABS) {
    const [a, b] = await Promise.all([readTab(tab, "FORMATTED_VALUE"), readTab(tab, "UNFORMATTED_VALUE")]);
    shown.valueRanges.push(a);
    under.valueRanges.push(b);
  }
} else {
  const bearer = await token();
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}`;
  meta = await get(`${base}?fields=sheets.properties.title`, bearer);
  const present = new Set(meta.sheets.map((s) => s.properties.title));
  const missing = TABS.filter((t) => !present.has(t));
  if (missing.length) throw new Error(`tabs not found in the sheet: ${missing.join(", ")}`);
  const ranges = TABS.map((t) => `ranges=${encodeURIComponent(`'${t}'`)}`).join("&");
  const read = (render) =>
    get(`${base}/values:batchGet?${ranges}&majorDimension=ROWS&valueRenderOption=${render}` +
        `&dateTimeRenderOption=SERIAL_NUMBER`, bearer);
  [shown, under] = await Promise.all([read("FORMATTED_VALUE"), read("UNFORMATTED_VALUE")]);
}

const lines = [];
const summary = {};
shown.valueRanges.forEach((vr, i) => {
  const tab = TABS[i];
  const rows = vr.values ?? [];
  const rawRows = under.valueRanges[i].values ?? [];
  // Header names as keys; a repeated header gets a suffix so no column is lost.
  const seen = {};
  const headers = (rows[0] ?? []).map((h, c) => {
    let name = String(h ?? "").trim() || `col_${c + 1}`;
    seen[name] = (seen[name] ?? 0) + 1;
    return seen[name] > 1 ? `${name}__${seen[name]}` : name;
  });
  let count = 0;
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    if (!row.some((v) => String(v ?? "").trim() !== "")) continue; // blank row
    const cells = {};
    const raw = {};
    headers.forEach((h, c) => {
      const v = row[c];
      if (v !== undefined && String(v).trim() !== "") {
        cells[h] = String(v);
        raw[h] = rawRows[r]?.[c] ?? null;
      }
    });
    lines.push(JSON.stringify({ tab, sheet_row: r + 1, cells, raw }));
    count++;
  }
  summary[tab] = { rows: count, headers };
});

const body = lines.join("\n") + "\n";
writeFileSync(outPath, body, { mode: 0o600 });
const sha256 = createHash("sha256").update(body).digest("hex");
writeFileSync(`${outPath}.meta.json`,
  JSON.stringify({ sheet_id: SHEET_ID, source: viaN8n ? "n8n" : "service-account", taken_at: new Date().toISOString(), sha256, tabs: summary }),
  { mode: 0o600 });
console.log(Object.entries(summary).map(([t, s]) => `${t}: ${s.rows} rows`).join("\n"));
console.log(`sha256 ${sha256}`);
