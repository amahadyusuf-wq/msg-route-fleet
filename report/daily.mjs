// MSG Route & Fleet — scheduled reports (GitHub's free scheduler).
// Every working evening: daily report. On Thursday night (end of the work week) also the weekly report. On the last day of the month also the monthly report.
// Each email has a short summary in the body and the full branded report attached as a PDF.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import admin from "firebase-admin";
import nodemailer from "nodemailer";

const require = createRequire(import.meta.url);
const R = require("../app/report.js");
const TZ = "Africa/Mogadishu";
const here = p => fileURLToPath(new URL(p, import.meta.url));
const SA = process.env.FIREBASE_SERVICE_ACCOUNT, SMTP_USER = process.env.REPORT_SMTP_USER, SMTP_PASS = process.env.REPORT_SMTP_PASS;
const DRY = process.env.DRY_RUN === "1";
if (!SA) { console.log("FIREBASE_SERVICE_ACCOUNT not set - skipping"); process.exit(0); }

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(SA)) });
const db = admin.firestore();
const cfg = readFileSync(here("../app/config.js"), "utf8");
const KEEP_DAYS = +((cfg.match(/PHOTO_KEEP_DAYS:\s*(\d+)/) || [])[1] || 120);
const OWNERS = [...(cfg.match(/ADMIN_EMAILS:\s*\[([^\]]*)\]/) || ["", ""])[1].matchAll(/"([^"]+)"/g)].map(m => m[1].toLowerCase());
const ZONES = [...(cfg.match(/ZONES:\s*\[([^\]]*)\]/) || ["", ""])[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
const LOGO = here("../app/img/msg-mark.png");
const RADIUS = +((cfg.match(/VISIT_RADIUS_M:\s*(\d+)/) || [])[1] || 100);

// a run that GitHub delays past midnight still reports the previous day
const nowLocal = new Date(Date.now() + 3 * 3600e3), lateNight = nowLocal.getUTCHours() < 4;
const today = process.env.REPORT_DATE || new Date(Date.now() + 3 * 3600e3 - (lateNight ? 864e5 : 0)).toISOString().slice(0, 10);
let kinds = ["daily"];
const wd = new Date(today + "T12:00:00Z").getUTCDay();          // 4 = Thursday, end of the work week; 5 = Friday, weekend
if (wd === 4) kinds.push("weekly");
if (R.addDays(today, 1).slice(8) === "01") kinds.push("monthly");
if (process.env.REPORT_KIND) kinds = [process.env.REPORT_KIND];

// housekeeping: remove photos older than PHOTO_KEEP_DAYS (keeps the database inside the free tier)
if (!DRY) {
  const old = await db.collection("photos").where("at", "<", Date.now() - KEEP_DAYS * 864e5).limit(400).get();
  if (!old.empty) { const b = db.batch(); old.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
  console.log("Old photos removed:", old.size);
  const TKEEP = +((cfg.match(/TRACK_KEEP_DAYS:\s*(\d+)/) || [])[1] || 120);
  const oldT = await db.collection("tracks").where("date", "<", new Date(Date.now() - TKEEP * 864e5).toISOString().slice(0, 10)).limit(450).get();
  if (!oldT.empty) { const b = db.batch(); oldT.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
  console.log("Old route points removed:", oldT.size);
}

// free-plan usage, counted from the system's own records (Google's usage service needs billing, so it is not used)
async function usage() {
  const u = { at: Date.now() };
  try {
    const cnt = async (n, f, op, v) => (await (f ? db.collection(n).where(f, op, v) : db.collection(n)).count().get()).data().count;
    const since = Date.now() - 864e5;
    [u.photos, u.tracks, u.visits, u.shops, u.audit] = await Promise.all(["photos", "tracks", "visits", "shops", "audit"].map(n => cnt(n)));
    const [tT, vT, pT, aT, hT] = await Promise.all([cnt("tracks", "date", "==", today), cnt("visits", "date", "==", today), cnt("photos", "at", ">=", since), cnt("audit", "at", ">=", since), cnt("handovers", "date", "==", today)]);
    // each location point also updates the live position; each visit also updates the shop
    u.writes = tT * 2 + vT * 2 + pT + aT + hT;
    const s = await db.collection("photos").orderBy("at", "desc").limit(10).get();
    const avg = s.empty ? 60000 : s.docs.reduce((a, d) => a + (d.data().img || "").length, 0) / s.size;
    u.storageMB = Math.round((u.photos * avg + u.tracks * 300 + (u.visits + u.shops + u.audit) * 800) / 1048576 * 10) / 10;
  } catch (e) { u.err = String(e.message || e); }
  return u;
}
const use = await usage();
console.log("Usage:", JSON.stringify(use));
if (!DRY) await db.collection("meta").doc("usage").set(use);
const pc = (n, m) => Math.round((n || 0) / m * 100);
const useHtml = `<p style="font:12px Arial,sans-serif;color:#666;margin:18px 0 0;border-top:1px solid #ddd;padding-top:8px"><b>Free-plan usage today</b> (only you see this): ` +
  `database writes about ${(use.writes || 0).toLocaleString()} of 20,000 (${pc(use.writes, 2e4)}%) · storage about ${use.storageMB || 0} MB of 1,024 MB (${pc(use.storageMB, 1024)}%) · photos kept ${(use.photos || 0).toLocaleString()}</p>`;

// housekeeping: change-history entries older than a year
if (!DRY) {
  const oldA = await db.collection("audit").where("at", "<", Date.now() - 365 * 864e5).limit(400).get();
  if (!oldA.empty) { const b = db.batch(); oldA.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
}

const all = async n => (await db.collection(n).get()).docs.map(d => ({ id: d.id, ...d.data() }));
const range = async (n, a, b) => (await db.collection(n).where("date", ">=", a).where("date", "<=", b).get()).docs.map(d => ({ id: d.id, ...d.data() }));
const periods = kinds.map(k => ({ kind: k, ...R.period(k, today) }));
const minFrom = periods.reduce((m, p) => p.from < m ? p.from : m, R.addDays(today, -6));
const maxTo = periods.reduce((m, p) => p.to > m ? p.to : m, today);
const [shops, drivers, vehicles, users, routes, visits, handovers, tracks] = await Promise.all([
  all("shops"), all("drivers"), all("vehicles"), all("users"), range("routes", minFrom, maxTo), range("visits", R.addDays(minFrom, -62), maxTo), range("handovers", minFrom, maxTo), range("tracks", today, today)]);
// store, fuel, return visits and exchange rate (fuel looks back 60 days for each vehicle's usual km per litre)
const safe = p => p.catch(e => { console.warn("load", e.message); return []; });
const [fuelprices, closes] = await Promise.all([safe(all("fuelprices")), safe(range("closes", minFrom, maxTo))]);
const [items, loads, stock, vouchers, odo, revisits, rates] = await Promise.all([safe(all("items")), safe(range("loads", minFrom, maxTo)), safe(range("stock", minFrom, maxTo)),
  safe(range("vouchers", R.addDays(minFrom, -60), maxTo)), safe(range("odo", R.addDays(minFrom, -60), maxTo)), safe(range("revisits", R.addDays(minFrom, -30), R.addDays(maxTo, 60))), safe(all("rates"))]);
const cfgv = k => (cfg.match(new RegExp(k + ':\\s*"([^"]*)"')) || [])[1];
const extra = { items, loads, stock, vouchers, odo, revisits, rates, fuelprices, closes, today, officeLabel: cfgv("OFFICE_LABEL") || "Management", adminNames: (() => { const m = cfg.match(/ADMIN_NAMES:\s*(\{[^}]*\})/); try { return m ? JSON.parse(m[1]) : {}; } catch (e) { return {}; } })(), lateStart: cfgv("LATE_START") || "08:15", closeDay: /CLOSE_DAY:\s*true/.test(cfg) };

const OWNER_ONLY = /REPORTS_OWNER_ONLY:\s*true/.test(cfg);
const EXTRA = [...(cfg.match(/REPORT_EMAILS:\s*\[([^\]]*)\]/) || ["", ""])[1].matchAll(/"([^"]+)"/g)].map(m => m[1].toLowerCase());
const to = OWNER_ONLY ? [...new Set([...OWNERS, ...EXTRA])] : [...new Set([...OWNERS, ...EXTRA, ...users.filter(u => u.dailyReport && u.email && ["admin", "manager", "viewer", "office"].includes(u.role)).map(u => u.email.toLowerCase())])];
const tx = SMTP_USER && SMTP_PASS ? nodemailer.createTransport({ service: "gmail", auth: { user: SMTP_USER, pass: SMTP_PASS } }) : null;
const chrome = ["google-chrome", "google-chrome-stable", "chromium-browser", "chromium"].find(c => { try { execFileSync("which", [c], { stdio: "ignore" }); return true; } catch (e) { return false; } });

// scheduled runs: the backup run sends only what the first run has not already sent
const auto = !process.env.REPORT_KIND && !process.env.REPORT_DATE && !DRY;
const markRef = auto ? db.collection("meta").doc("reports") : null;
const sentMark = auto ? ((await markRef.get()).data() || {}) : {};
// late check (REPORT_MODE=update, about 23:30): resend a report only if its figures changed after it was sent
const UPDATE = process.env.REPORT_MODE === "update" && auto;
const figs = S => ({ visits: S.perDriver.reduce((a, x) => a + x.n, 0), cartons: S.cartons, sales: S.sale, collected: S.collected, handed: S.handed, flagged: S.flagged.length, unplanned: S.unplanned.length, waiting: S.pending.length + S.proposed.length });
const curT = o => Object.entries(o || {}).filter(([, v]) => +v).map(([c, v]) => (c === "USD" ? "$" : c + " ") + Math.round(v * 100) / 100).join(" + ") || "0";
function changes(a, b) {
  const L = { visits: "shop visits", cartons: "cartons sold", sales: "sales", collected: "cash collected", handed: "cash handed in to office", flagged: "flagged visits", unplanned: "unplanned visits", waiting: "items waiting for office approval" };
  return Object.keys(L).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => typeof b[k] === "object" ? `${L[k]} ${curT(a[k])} → ${curT(b[k])}` : `${L[k]} ${a[k]} → ${b[k]}`);
}
// map tiles for the route maps: fetched once and embedded so the PDF needs no internet
const tileCache = {};
async function embedTiles(html) {
  const urls = [...new Set(html.match(/https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png/g) || [])].slice(0, 300);
  for (const u of urls) {
    if (!tileCache[u]) try { const r = await fetch(u, { headers: { "User-Agent": "MSG-Route-Fleet-reports/1.0 (msg.route.reports@gmail.com)" } });
      if (r.ok) tileCache[u] = "data:image/png;base64," + Buffer.from(await r.arrayBuffer()).toString("base64"); } catch (e) { console.warn("tile", u, e.message); }
    if (tileCache[u]) html = html.split(u).join(tileCache[u]);
  }
  return html;
}
const hhmm = ts => new Date(ts + 3 * 3600e3).toISOString().slice(11, 16);
for (const p of periods) {
  let updateNote = null;
  if (UPDATE) {
    if (sentMark[p.kind] !== p.to) { console.log(p.kind, "not sent yet for", p.to, "- late check only updates reports already sent"); continue; }
    else if (sentMark[p.kind + "Upd"] === p.to) { console.log(p.kind, "update already sent for", p.to); continue; }
    else if (!sentMark[p.kind + "Figs"]) { console.log(p.kind, "no saved figures to compare - skipping"); continue; }
    else {
      const S = R.email({ ...p, ...extra, shops, drivers, vehicles, routes, visits, handovers, tracks: null, zones: ZONES, tz: TZ, radius: RADIUS }).stats;
      const ch = changes(sentMark[p.kind + "Figs"], figs(S));
      if (!ch.length) { console.log(p.kind, "no changes since", hhmm(sentMark[p.kind + "At"] || Date.now()), "- no update needed"); continue; }
      updateNote = `Entries were added or changed after the report sent at ${hhmm(sentMark[p.kind + "At"] || Date.now())}. This replaces that report. Changes: ${ch.join("; ")}.`;
    }
  } else if (auto && sentMark[p.kind] === p.to && !(sentMark[p.kind + "At"] && +hhmm(sentMark[p.kind + "At"]).slice(0, 2) < 12 && new Date(sentMark[p.kind + "At"] + 3 * 3600e3).toISOString().slice(0, 10) === p.to)) { console.log(p.kind, "already sent for", p.to, "- skipping"); continue; }
  // (a report for a day sent before noon that same day was premature, so the evening run sends it again)
  if (p.kind === "daily" && wd === 5 && !process.env.REPORT_KIND && !visits.some(v => v.date === today)) { console.log("Friday with no activity - no daily report"); continue; }
  const data = { ...p, ...extra, shops, drivers, vehicles, routes, visits, handovers, tracks: p.kind === "daily" ? tracks : null, zones: ZONES, tz: TZ, radius: RADIUS, generatedAt: Date.now(), updateNote };
  const full = R.build({ ...data, logo: "file://" + LOGO });
  const mail = R.email({ ...data, logoCid: "logo" });
  if (to.every(e => OWNERS.includes(e))) mail.html += useHtml;   // usage figures only when the email goes to the owner alone
  const base = `MSG_${R.TITLE[p.kind].replace(" ", "_")}_${p.from}${p.to !== p.from ? "_to_" + p.to : ""}${updateNote ? "_updated" : ""}`;
  const htmlFile = here(`./${base}.html`), pdfFile = here(`./${base}.pdf`);
  const banner = process.env.SAMPLE_BANNER ? `<style>.rpt .hd .rt::before{content:"${process.env.SAMPLE_BANNER}";display:inline-block;background:#e31e24;color:#fff;font:700 9px Arial;padding:1mm 3mm;border-radius:1mm;margin-bottom:1.5mm}</style>` : "";
  full.html = await embedTiles(full.html);
  writeFileSync(htmlFile, `<!doctype html><html><head><meta charset="utf-8"><title>${base}</title><style>${full.css} body{margin:0}</style></head><body>${banner}${full.html}</body></html>`);
  let pdf = null;
  if (chrome) {
    try { execFileSync(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-pdf-header-footer", "--allow-file-access-from-files", `--print-to-pdf=${pdfFile}`, "file://" + htmlFile], { stdio: "ignore", timeout: 90000 }); pdf = existsSync(pdfFile) ? pdfFile : null; }
    catch (e) { console.log("PDF failed:", e.message); }
  }
  // the owner gets a hidden copy (BCC); the email is addressed to the other recipients
  const shown = to.filter(e => !OWNERS.includes(e)), bcc = shown.length ? to.filter(e => OWNERS.includes(e)) : [];
  const toList = shown.length ? shown : to;
  console.log(mail.subject, "| PDF:", pdf ? "yes" : "no", "| To:", toList.join(", "), "| Bcc:", bcc.join(", ") || "-");
  if (DRY) { writeFileSync(here(`./${base}.email.html`), mail.html.replace("cid:logo", "file://" + LOGO)); continue; }
  if (!tx) { console.log("REPORT_SMTP_USER / REPORT_SMTP_PASS not set - email not sent"); continue; }
  await tx.sendMail({ from: `"MSG Route & Fleet" <${SMTP_USER}>`, to: toList.join(", "), ...(bcc.length ? { bcc: bcc.join(", ") } : {}), subject: mail.subject, html: mail.html,
    attachments: [{ filename: "msg.png", path: LOGO, cid: "logo" }, ...(pdf ? [{ filename: base + ".pdf", path: pdf }] : [])] });
  console.log("Sent", p.kind, "to", to.length, "recipients");
  if (auto) await markRef.set({ [p.kind]: p.to, [p.kind + "Figs"]: figs(mail.stats), [p.kind + "At"]: Date.now(), ...(updateNote ? { [p.kind + "Upd"]: p.to } : {}) }, { merge: true });
}
