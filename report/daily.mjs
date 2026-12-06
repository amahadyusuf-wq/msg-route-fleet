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
}

// free-plan usage over the last 24 hours (shown in Settings and, while reports go to the owner only, in the email)
async function usage() {
  const u = { at: Date.now() };
  try {
    const pid = JSON.parse(SA).project_id, tok = (await admin.app().options.credential.getAccessToken()).access_token;
    const end = new Date(), start = new Date(Date.now() - 864e5);
    const get = async m => {
      const q = new URLSearchParams({ filter: `metric.type="firestore.googleapis.com/document/${m}"`, "interval.startTime": start.toISOString(), "interval.endTime": end.toISOString(),
        "aggregation.alignmentPeriod": "86400s", "aggregation.perSeriesAligner": "ALIGN_SUM", "aggregation.crossSeriesReducer": "REDUCE_SUM" });
      const r = await fetch(`https://monitoring.googleapis.com/v3/projects/${pid}/timeSeries?${q}`, { headers: { Authorization: "Bearer " + tok } });
      const j = await r.json(); if (!r.ok) throw new Error(((j.error || {}).status || r.status) + ": " + ((j.error || {}).message || "").slice(0, 200));
      return (j.timeSeries || []).reduce((s, ts) => s + ts.points.reduce((a, p) => a + +(p.value.int64Value || 0), 0), 0);
    };
    [u.reads, u.writes, u.deletes] = await Promise.all(["read_count", "write_count", "delete_count"].map(get));
  } catch (e) { u.err = String(e.message || e); }
  try {
    const cnt = async n => (await db.collection(n).count().get()).data().count;
    [u.photos, u.tracks, u.visits, u.shops, u.audit] = await Promise.all(["photos", "tracks", "visits", "shops", "audit"].map(cnt));
    const s = await db.collection("photos").orderBy("at", "desc").limit(10).get();
    const avg = s.empty ? 60000 : s.docs.reduce((a, d) => a + (d.data().img || "").length, 0) / s.size;
    u.storageMB = Math.round((u.photos * avg + u.tracks * 300 + (u.visits + u.shops + u.audit) * 800) / 1048576 * 10) / 10;
  } catch (e) { u.err2 = String(e.message || e); }
  return u;
}
const use = await usage();
console.log("Usage:", JSON.stringify(use));
if (!DRY) await db.collection("meta").doc("usage").set(use);
const pc = (n, m) => Math.round((n || 0) / m * 100);
const useHtml = `<p style="font:12px Arial,sans-serif;color:#666;margin:18px 0 0;border-top:1px solid #ddd;padding-top:8px"><b>Free-plan usage, last 24 hours</b> (only you see this): ` +
  (use.err ? "reads/writes not available yet (needs the Monitoring Viewer permission)" : `reads ${(use.reads || 0).toLocaleString()} of 50,000 (${pc(use.reads, 5e4)}%) · writes ${(use.writes || 0).toLocaleString()} of 20,000 (${pc(use.writes, 2e4)}%)`) +
  (use.storageMB != null ? ` · storage about ${use.storageMB} MB of 1,024 MB (${pc(use.storageMB, 1024)}%)` : "") + "</p>";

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
  all("shops"), all("drivers"), all("vehicles"), all("users"), range("routes", minFrom, maxTo), range("visits", minFrom, maxTo), range("handovers", minFrom, maxTo), range("tracks", today, today)]);

const OWNER_ONLY = /REPORTS_OWNER_ONLY:\s*true/.test(cfg);
const to = OWNER_ONLY ? OWNERS : [...new Set([...OWNERS, ...users.filter(u => u.dailyReport && u.email && ["admin", "viewer", "office"].includes(u.role)).map(u => u.email.toLowerCase())])];
const tx = SMTP_USER && SMTP_PASS ? nodemailer.createTransport({ service: "gmail", auth: { user: SMTP_USER, pass: SMTP_PASS } }) : null;
const chrome = ["google-chrome", "google-chrome-stable", "chromium-browser", "chromium"].find(c => { try { execFileSync("which", [c], { stdio: "ignore" }); return true; } catch (e) { return false; } });

// scheduled runs: the backup run sends only what the first run has not already sent
const auto = !process.env.REPORT_KIND && !process.env.REPORT_DATE && !DRY;
const markRef = auto ? db.collection("meta").doc("reports") : null;
const sentMark = auto ? ((await markRef.get()).data() || {}) : {};
for (const p of periods) {
  if (auto && sentMark[p.kind] === p.to) { console.log(p.kind, "already sent for", p.to, "- skipping"); continue; }
  if (p.kind === "daily" && wd === 5 && !process.env.REPORT_KIND && !visits.some(v => v.date === today)) { console.log("Friday with no activity - no daily report"); continue; }
  const data = { ...p, shops, drivers, vehicles, routes, visits, handovers, tracks: p.kind === "daily" ? tracks : null, zones: ZONES, tz: TZ, radius: RADIUS, generatedAt: Date.now() };
  const full = R.build({ ...data, logo: "file://" + LOGO });
  const mail = R.email({ ...data, logoCid: "logo" });
  if (OWNER_ONLY) mail.html += useHtml;
  const base = `MSG_${R.TITLE[p.kind].replace(" ", "_")}_${p.from}${p.to !== p.from ? "_to_" + p.to : ""}`;
  const htmlFile = here(`./${base}.html`), pdfFile = here(`./${base}.pdf`);
  const banner = process.env.SAMPLE_BANNER ? `<style>.rpt .hd .rt::before{content:"${process.env.SAMPLE_BANNER}";display:inline-block;background:#e31e24;color:#fff;font:700 9px Arial;padding:1mm 3mm;border-radius:1mm;margin-bottom:1.5mm}</style>` : "";
  writeFileSync(htmlFile, `<!doctype html><html><head><meta charset="utf-8"><title>${base}</title><style>${full.css} body{margin:0}</style></head><body>${banner}${full.html}</body></html>`);
  let pdf = null;
  if (chrome) {
    try { execFileSync(chrome, ["--headless=new", "--no-sandbox", "--disable-gpu", "--no-pdf-header-footer", "--allow-file-access-from-files", `--print-to-pdf=${pdfFile}`, "file://" + htmlFile], { stdio: "ignore", timeout: 90000 }); pdf = existsSync(pdfFile) ? pdfFile : null; }
    catch (e) { console.log("PDF failed:", e.message); }
  }
  console.log(mail.subject, "| PDF:", pdf ? "yes" : "no", "| To:", to.join(", "));
  if (DRY) { writeFileSync(here(`./${base}.email.html`), mail.html.replace("cid:logo", "file://" + LOGO)); continue; }
  if (!tx) { console.log("REPORT_SMTP_USER / REPORT_SMTP_PASS not set - email not sent"); continue; }
  await tx.sendMail({ from: `"MSG Route & Fleet" <${SMTP_USER}>`, to: to.join(", "), subject: mail.subject, html: mail.html,
    attachments: [{ filename: "msg.png", path: LOGO, cid: "logo" }, ...(pdf ? [{ filename: base + ".pdf", path: pdf }] : [])] });
  console.log("Sent", p.kind, "to", to.length, "recipients");
  if (auto) await markRef.set({ [p.kind]: p.to }, { merge: true });
}
