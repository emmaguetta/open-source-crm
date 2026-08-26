// Pulls your conversations (LinkedIn DMs, emails, WhatsApp) and calendar events
// from Unipile into the CRM TSVs. Idempotent: every interaction is keyed by a
// source_ref, re-running updates rows instead of duplicating them.
//
// Usage:  npm run accounts   (list connected account ids for .env)
//         npm run sync
import { readFile, writeFile, rename, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { UnipileClient } from "unipile-node-sdk";

// ---------- config ----------
function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}. Copy .env.example to .env and fill it.`);
  return v;
}
const config = {
  dsn: required("UNIPILE_DSN"),
  apiKey: required("UNIPILE_API_KEY"),
  linkedinAccountId: process.env.LINKEDIN_ACCOUNT_ID ?? "",
  emailAccountId: process.env.EMAIL_ACCOUNT_ID ?? "",
  whatsappAccountId: process.env.WHATSAPP_ACCOUNT_ID ?? "",
  calendarAccountId: process.env.CALENDAR_ACCOUNT_ID ?? "",
  meEmails: (process.env.ME_EMAILS ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean),
  lookbackDays: Number(process.env.SYNC_LOOKBACK_DAYS ?? 30),
  maxChats: Number(process.env.SYNC_MAX_CHATS ?? 60),
  maxEmails: Number(process.env.SYNC_MAX_EMAILS ?? 150),
  maxWaChats: Number(process.env.SYNC_MAX_WA_CHATS ?? 60),
};

const DATA_DIR = fileURLToPath(new URL("../data", import.meta.url));
const CONTACTS_PATH = `${DATA_DIR}/contacts.tsv`;
const CALLS_PATH = `${DATA_DIR}/calls.tsv`;
const EVENTS_PATH = `${DATA_DIR}/events.tsv`;
const STATE_PATH = fileURLToPath(new URL("./.state.json", import.meta.url));

const NOW = new Date();
const TODAY = NOW.toISOString().slice(0, 10);

// ---------- unipile client ----------
const client = new UnipileClient(`https://${config.dsn}`, config.apiKey);

async function raw(path) {
  const res = await fetch(`https://${config.dsn}${path}`, {
    headers: { "X-API-KEY": config.apiKey, accept: "application/json" },
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`Unipile GET ${path} -> ${res.status}: ${body}`);
  return body ? JSON.parse(body) : {};
}

// retry with backoff on 429 (Unipile rate limit)
async function withRetry(label, fn, fallback) {
  const delays = [3000, 10000, 25000, 60000];
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fn();
    } catch (e) {
      const msg = String(e?.message ?? "");
      const is429 = msg.includes("-> 429") || msg.includes("429");
      if (!is429 || attempt === delays.length) {
        console.error(`  ! ${label}: ${msg.slice(0, 160)}`);
        return fallback;
      }
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
  return fallback;
}

async function pageItems(fetchPage, { max, stop, label }) {
  const out = [];
  let cursor;
  while (out.length < max) {
    const resp = await withRetry(label, () => fetchPage(cursor), { items: [] });
    const items = resp.items ?? [];
    for (const it of items) {
      if (stop && stop(it)) return out;
      out.push(it);
      if (out.length >= max) return out;
    }
    cursor = resp.cursor;
    if (!cursor || items.length === 0) break;
  }
  return out;
}

// ---------- tsv helpers ----------
async function readTsv(path) {
  const text = await readFile(path, "utf8");
  const lines = text.replace(/\r\n/g, "\n").split("\n").filter((l) => l.length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };
  const headers = lines[0].split("\t");
  const rows = lines.slice(1).map((l) => {
    const cells = l.split("\t");
    while (cells.length < headers.length) cells.push("");
    return cells;
  });
  return { headers, rows };
}
async function writeTsv(path, t) {
  const lines = [t.headers.join("\t"), ...t.rows.map((r) => r.join("\t"))];
  const tmp = `${path}.tmp`;
  await writeFile(tmp, lines.join("\n") + "\n", "utf8");
  await rename(tmp, path);
}
const sanitize = (v) => String(v ?? "").replace(/\r/g, "").replace(/\n+/g, ". ").replace(/\t+/g, " ").trim();
function colIndex(t) {
  const idx = {};
  t.headers.forEach((h, i) => (idx[h] = i));
  return idx;
}
function ensureColumn(t, name) {
  if (t.headers.includes(name)) return;
  t.headers.push(name);
  for (const r of t.rows) while (r.length < t.headers.length) r.push("");
}
async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

// ---------- small utils ----------
const truncate = (s, n) => ((s = (s ?? "").trim()), s.length > n ? s.slice(0, n) + "..." : s);
const normEmail = (s) => String(s ?? "").trim().toLowerCase() || "";
const liSlug = (url) => {
  const m = String(url ?? "").match(/linkedin\.com\/in\/([^/?#]+)/i);
  return m ? decodeURIComponent(m[1]).toLowerCase() : "";
};
const phoneDigits = (s) => String(s ?? "").replace(/\D/g, "").slice(-9); // compare last 9 digits
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function chatText(msgs, counterName) {
  const sorted = msgs.filter((m) => m.text).sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
  if (sorted.length === 0) return null;
  const last = sorted[sorted.length - 1];
  const who = (m) => (m.is_sender ? "me" : counterName || "them");
  return {
    date: String(last.timestamp).slice(0, 10),
    lastTs: String(last.timestamp),
    summary: `${sorted.length} msg, last (${who(last)}): ${truncate(last.text, 120)}`,
    detailed: sorted.slice(-15).map((m) => `[${String(m.timestamp).slice(0, 10)}] ${who(m)}: ${truncate(m.text, 300)}`).join(" | "),
  };
}

// ---------- state (cursors + profile cache) ----------
async function loadState() {
  try { return JSON.parse(await readFile(STATE_PATH, "utf8")); } catch { return {}; }
}

// ---------- upsert interactions (calls.tsv) ----------
function makeCallsCtx(tsv) {
  for (const col of ["source_ref", "detailed_summary"]) ensureColumn(tsv, col);
  const idx = colIndex(tsv);
  const bySourceRef = new Map();
  tsv.rows.forEach((r, i) => { if (r[idx.source_ref]) bySourceRef.set(r[idx.source_ref], i); });
  return { tsv, idx, bySourceRef };
}
function upsertCall(ctx, sourceRef, data) {
  const { tsv, idx } = ctx;
  const set = (row, col, val) => { if (idx[col] != null) row[idx[col]] = sanitize(val); };
  const existing = ctx.bySourceRef.get(sourceRef);
  if (existing != null) {
    const row = tsv.rows[existing];
    set(row, "date", data.date);
    set(row, "summary", data.summary);
    set(row, "detailed_summary", data.detailed);
    set(row, "updated_by", "Sync");
    set(row, "updated_at", TODAY);
    return "update";
  }
  const row = new Array(tsv.headers.length).fill("");
  set(row, "id", data.id);
  set(row, "contact_id", data.contact_id);
  set(row, "date", data.date);
  set(row, "type", data.type);
  set(row, "summary", data.summary);
  set(row, "detailed_summary", data.detailed);
  set(row, "source_ref", sourceRef);
  set(row, "created_by", "Sync");
  set(row, "created_at", TODAY);
  tsv.rows.push(row);
  ctx.bySourceRef.set(sourceRef, tsv.rows.length - 1);
  return "new";
}

// ---------- main ----------
async function main() {
  const state = await loadState();
  const lookbackISO = new Date(NOW.getTime() - config.lookbackDays * 86400000).toISOString();
  const since = (key) => (state[key] && state[key] > lookbackISO ? state[key] : lookbackISO);

  const contacts = await readTsv(CONTACTS_PATH);
  const cci = colIndex(contacts);
  const bySlug = new Map();
  const byEmail = new Map();
  const byPhone = new Map();
  for (const r of contacts.rows) {
    const id = r[cci.id];
    const slug = liSlug(r[cci.linkedin]);
    if (slug && !bySlug.has(slug)) bySlug.set(slug, id);
    const em = normEmail(r[cci.email]);
    if (em && !byEmail.has(em)) byEmail.set(em, id);
    const ph = phoneDigits(r[cci.phone]);
    if (ph && !byPhone.has(ph)) byPhone.set(ph, id);
  }
  console.log(`Contacts indexed: ${bySlug.size} LinkedIn, ${byEmail.size} emails, ${byPhone.size} phones`);

  const calls = await readTsv(CALLS_PATH);
  const ctx = makeCallsCtx(calls);
  const stats = { li: 0, em: 0, wa: 0, ev: 0, skipped: 0 };

  // ===== LinkedIn DMs =====
  if (config.linkedinAccountId) {
    const liSince = since("linkedin_since");
    console.log(`\n[LinkedIn] since ${liSince.slice(0, 10)}`);
    const profiles = state.profiles ?? {};
    let maxTs = liSince;
    const chats = await pageItems(
      (cursor) => client.messaging.getAllChats({ account_id: config.linkedinAccountId, limit: 50, ...(cursor ? { cursor } : {}) }),
      { max: config.maxChats, stop: (c) => (c.timestamp ?? "") < liSince, label: "getAllChats" },
    );
    for (const chat of chats) {
      if (chat.type !== 0) continue; // 1:1 only
      // Unipile attendee profile_url is obfuscated; resolve the vanity via getProfile (cached).
      let prof = profiles[chat.attendee_provider_id];
      if (!prof) {
        const p = await withRetry("getProfile", () =>
          client.users.getProfile({ account_id: config.linkedinAccountId, identifier: chat.attendee_provider_id }), null);
        prof = p
          ? { slug: (p.public_identifier ?? "").toLowerCase(), name: `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim() }
          : { slug: "", name: "" };
        profiles[chat.attendee_provider_id] = prof;
        await sleep(300);
      }
      const contactId = prof.slug ? bySlug.get(prof.slug) : undefined;
      if (!contactId) { stats.skipped++; continue; }
      const msgs = await pageItems(
        (cursor) => client.messaging.getAllMessagesFromChat({ chat_id: chat.id, limit: 20, ...(cursor ? { cursor } : {}) }),
        { max: 20, label: "getAllMessagesFromChat" },
      );
      const txt = chatText(msgs, prof.name);
      if (!txt) continue;
      if (txt.lastTs > maxTs) maxTs = txt.lastTs;
      upsertCall(ctx, `li:${chat.provider_id}`, {
        id: `${contactId}-li-${String(chat.provider_id).slice(-8)}`,
        contact_id: contactId, date: txt.date, type: "LinkedIn DM", summary: txt.summary, detailed: txt.detailed,
      });
      stats.li++;
    }
    state.linkedin_since = maxTs;
    state.profiles = profiles;
    console.log(`  ${stats.li} conversations logged (${stats.skipped} not in CRM, skipped)`);
  }

  // ===== Email =====
  if (config.emailAccountId) {
    const emSince = since("email_since");
    console.log(`\n[Email] since ${emSince.slice(0, 10)}`);
    let maxTs = emSince;
    const mails = await pageItems(
      (cursor) => client.email.getAll({ account_id: config.emailAccountId, limit: 50, ...(cursor ? { cursor } : {}) }),
      { max: config.maxEmails, stop: (m) => String(m.date ?? "") < emSince, label: "email.getAll" },
    );
    // group by thread, keep the latest message per thread
    const threads = new Map();
    for (const mail of mails) {
      const d = String(mail.date ?? "");
      if (d > maxTs) maxTs = d;
      const key = mail.thread_id || mail.message_id || mail.id;
      const t = threads.get(key);
      if (!t || d >= t.date) threads.set(key, { mail, date: d });
    }
    for (const [key, { mail, date }] of threads) {
      const sent = mail.role === "sent";
      const counter = sent ? mail.to_attendees?.[0] : mail.from_attendee;
      const cand = normEmail(counter?.identifier);
      if (!cand || config.meEmails.includes(cand)) continue;
      const contactId = byEmail.get(cand);
      if (!contactId) continue;
      const subject = mail.subject ?? "(no subject)";
      upsertCall(ctx, `em:${key}`, {
        id: `${contactId}-em-${String(key).slice(-8)}`,
        contact_id: contactId, date: date.slice(0, 10), type: "Email",
        summary: `${sent ? "-> " : "<- "}${truncate(subject, 90)}`,
        detailed: `Subject: ${subject}. ${truncate(mail.body_plain ?? "", 1500)}`,
      });
      stats.em++;
    }
    state.email_since = maxTs;
    console.log(`  ${stats.em} threads logged`);
  }

  // ===== WhatsApp (1:1 chats matched by phone) =====
  if (config.whatsappAccountId) {
    const waSince = since("whatsapp_since");
    console.log(`\n[WhatsApp] since ${waSince.slice(0, 10)}`);
    let maxTs = waSince;
    const chats = await pageItems(
      (cursor) => client.messaging.getAllChats({ account_id: config.whatsappAccountId, limit: 50, ...(cursor ? { cursor } : {}) }),
      { max: config.maxWaChats, stop: (c) => (c.timestamp ?? "") < waSince, label: "wa.getAllChats" },
    );
    for (const chat of chats) {
      if (chat.type !== 0) continue; // 1:1 only, groups skipped
      const phone = phoneDigits(String(chat.attendee_provider_id ?? "").split("@")[0]);
      const contactId = phone ? byPhone.get(phone) : undefined;
      if (!contactId) continue; // unknown chats are never read
      const msgs = await pageItems(
        (cursor) => client.messaging.getAllMessagesFromChat({ chat_id: chat.id, limit: 30, ...(cursor ? { cursor } : {}) }),
        { max: 30, label: "wa.getAllMessagesFromChat" },
      );
      const txt = chatText(msgs, "");
      if (!txt) continue;
      if (txt.lastTs > maxTs) maxTs = txt.lastTs;
      upsertCall(ctx, `wa:${chat.attendee_provider_id}`, {
        id: `${contactId}-wa-${phone.slice(-6)}`,
        contact_id: contactId, date: txt.date, type: "WhatsApp", summary: txt.summary, detailed: txt.detailed,
      });
      stats.wa++;
    }
    state.whatsapp_since = maxTs;
    console.log(`  ${stats.wa} chats logged`);
  }

  // ===== Calendar (upcoming events -> data/events.tsv) =====
  if (config.calendarAccountId) {
    console.log(`\n[Calendar]`);
    const EVENT_HEADERS = ["id", "date", "title", "contact_id", "attendees"];
    const events = { headers: [...EVENT_HEADERS], rows: [] };
    const horizon = new Date(NOW.getTime() + 45 * 86400000).toISOString().slice(0, 10);
    const calResp = await raw(`/api/v1/calendars?account_id=${config.calendarAccountId}`).catch(() => ({}));
    for (const cal of calResp.data ?? calResp.items ?? []) {
      const evResp = await raw(`/api/v1/calendars/${encodeURIComponent(cal.id)}/events?account_id=${config.calendarAccountId}&limit=300`).catch(() => ({}));
      for (const ev of evResp.data ?? evResp.items ?? []) {
        if (ev.is_cancelled) continue;
        const start = ev.start?.date_time ?? ev.start?.date ?? (typeof ev.start === "string" ? ev.start : "");
        const startDate = String(start).slice(0, 10);
        if (!startDate || startDate < TODAY || startDate > horizon) continue;
        const attendees = (ev.attendees ?? []).map((a) => normEmail(a.email ?? a.identifier)).filter(Boolean);
        const contactId = attendees.map((e) => byEmail.get(e)).find(Boolean) ?? "";
        events.rows.push([`cal:${ev.id}`, startDate, sanitize(ev.title ?? ""), contactId, attendees.join(",")].map(sanitize));
        stats.ev++;
      }
    }
    events.rows.sort((a, b) => a[1].localeCompare(b[1]));
    await writeTsv(EVENTS_PATH, events);
    console.log(`  ${stats.ev} upcoming events -> data/events.tsv`);
  }

  await writeTsv(CALLS_PATH, calls);
  await writeFile(STATE_PATH, JSON.stringify(state, null, 2));
  console.log(`\nDone. Interactions in data/calls.tsv, cursors in sync/.state.json.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
