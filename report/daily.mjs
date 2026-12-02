// MSG Route & Fleet — daily activity report (runs on GitHub's scheduler, emails admins + management viewers)
import { readFileSync } from "node:fs";
import admin from "firebase-admin";
import nodemailer from "nodemailer";

const TZ = "Africa/Mogadishu", GAP_MIN = 20;
const SA = process.env.FIREBASE_SERVICE_ACCOUNT, SMTP_USER = process.env.REPORT_SMTP_USER, SMTP_PASS = process.env.REPORT_SMTP_PASS;
const DRY = process.env.DRY_RUN === "1";
if (!SA) { console.log("FIREBASE_SERVICE_ACCOUNT not set - skipping"); process.exit(0); }

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(SA)) });
const db = admin.firestore();
const cfg = readFileSync(new URL("../app/config.js", import.meta.url), "utf8");
const KEEP_DAYS = +((cfg.match(/PHOTO_KEEP_DAYS:\s*(\d+)/) || [])[1] || 120);
const OWNERS = [...(cfg.match(/ADMIN_EMAILS:\s*\[([^\]]*)\]/) || ["", ""])[1].matchAll(/"([^"]+)"/g)].map(m => m[1].toLowerCase());

const day = process.env.REPORT_DATE || new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const hm = ms => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
const esc = v => String(v ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = (n, c) => c === "SLSH" ? "SLSH " + Math.round(n || 0).toLocaleString("en") : "$" + (+n || 0).toLocaleString("en", { maximumFractionDigits: 2 });
const all = async n => (await db.collection(n).get()).docs.map(d => ({ id: d.id, ...d.data() }));
const where = async (n, f, v) => (await db.collection(n).where(f, "==", v).get()).docs.map(d => ({ id: d.id, ...d.data() }));

// housekeeping: remove photos older than PHOTO_KEEP_DAYS (keeps the database inside the free tier)
if (!DRY) {
  const old = await db.collection("photos").where("at", "<", Date.now() - KEEP_DAYS * 864e5).limit(400).get();
  if (!old.empty) { const b = db.batch(); old.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
  console.log("Old photos removed:", old.size);
}
const [shops, drivers, vehicles, users, routes, visits, tracks, positions] = await Promise.all([
  all("shops"), all("drivers"), all("vehicles"), all("users"), where("routes", "date", day), where("visits", "date", day), where("tracks", "date", day), all("positions")]);
const S = id => shops.find(s => s.id === id) || {}, D = id => drivers.find(d => d.id === id) || {};
const tot = (vs, k) => { const o = {}; vs.forEach(v => o[v.currency || "USD"] = (o[v.currency || "USD"] || 0) + (+v[k] || 0)); return Object.entries(o).filter(([, n]) => n).map(([c, n]) => money(n, c)).join(" + ") || "$0"; };

// per driver
const active = drivers.filter(d => d.active !== false);
const rows = active.map(d => {
  const r = routes.find(x => x.driverId === d.id), ids = (r && r.shopIds) || [], vs = visits.filter(v => v.driverId === d.id);
  const done = ids.filter(id => vs.some(v => v.shopId === id)).length;
  const tr = tracks.filter(p => p.driverId === d.id).sort((a, b) => a.at - b.at), gaps = [];
  for (let i = 1; i < tr.length; i++) if (tr[i].at - tr[i - 1].at > GAP_MIN * 60000) gaps.push(hm(tr[i - 1].at) + "–" + hm(tr[i].at));
  const p = positions.find(x => x.id === d.id);
  const off = p && p.status === "off" && p.offSince && new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(p.offSince)) === day ? "Off since " + hm(p.offSince) : "";
  const veh = vehicles.find(v => v.id === ((r && r.vehicleId) || d.vehicleId));
  return { d, veh, planned: ids.length, done, n: vs.length, ctn: vs.reduce((a, v) => a + (+v.cartons || 0), 0), sale: tot(vs, "sale"), col: tot(vs, "collected"),
    track: tr.length ? `${hm(tr[0].at)}–${hm(tr[tr.length - 1].at)}` : "No tracking", gaps: [off, ...gaps].filter(Boolean).join(", ") };
}).filter(x => x.planned || x.n || x.track !== "No tracking");
const planned = routes.reduce((a, r) => a + (r.shopIds || []).length, 0);
const done = routes.reduce((a, r) => a + (r.shopIds || []).filter(id => visits.some(v => v.shopId === id)).length, 0);
const missed = routes.flatMap(r => (r.shopIds || []).filter(id => !visits.some(v => v.shopId === id)).map(id => ({ s: S(id), d: D(r.driverId) })));
const flagged = visits.filter(v => v.flagged), unplanned = visits.filter(v => v.unplanned);
const pending = shops.filter(s => s.status === "pending"), pb = shops.filter(s => s.proposedBalance);
const owed = {}; shops.filter(s => !s.status || s.status === "active").forEach(s => Object.entries(s.balance || {}).forEach(([c, n]) => owed[c] = (owed[c] || 0) + (+n || 0)));
const owedTxt = Object.entries(owed).filter(([, n]) => n).map(([c, n]) => money(n, c)).join(" + ") || "$0";

// email
const RED = "#e31e24", INK = "#23262b", MUTE = "#6b7280", LINE = "#e5e7eb";
const th = h => `<th style="text-align:left;padding:8px;border-bottom:2px solid ${INK};font-size:12px;color:${INK}">${h}</th>`;
const td = (v, x = "") => `<td style="padding:8px;border-bottom:1px solid ${LINE};font-size:13px;${x}">${v}</td>`;
const kpi = (l, v) => `<td style="padding:12px;background:#f7f7f8;border-radius:8px;width:25%"><div style="font-size:11px;color:${MUTE}">${l}</div><div style="font-size:20px;font-weight:700;color:${INK}">${v}</div></td>`;
const sec = (title, n, body) => `<h3 style="margin:22px 0 6px;color:${INK};font-size:15px">${title} <span style="color:${n ? RED : MUTE}">(${n})</span></h3>${body}`;
const list = items => items.length ? `<ul style="margin:0;padding-left:18px;font-size:13px">${items.map(i => `<li style="margin:3px 0">${i}</li>`).join("")}</ul>` : `<p style="color:${MUTE};font-size:13px;margin:0">None.</p>`;
const prettyDay = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(day + "T12:00:00Z"));
const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:720px;margin:auto;color:${INK}">
  <table width="100%" style="border-bottom:3px solid ${RED};padding-bottom:10px"><tr><td><img src="cid:logo" width="44" style="vertical-align:middle"> <b style="font-size:16px;vertical-align:middle">MSG GROUP</b></td>
  <td style="text-align:right;font-size:12px;color:${MUTE}">Route &amp; Fleet · Daily report</td></tr></table>
  <h2 style="margin:16px 0 4px">Daily activity – ${esc(prettyDay)}</h2>
  <p style="color:${MUTE};font-size:13px;margin:0 0 12px">Hargeisa · drivers, visits, sales and collections</p>
  <table width="100%" cellspacing="6"><tr>${kpi("Shops visited / planned", `${done} / ${planned}`)}${kpi("Sales", esc(tot(visits, "sale")))}${kpi("Cash collected", esc(tot(visits, "collected")))}${kpi("Cartons sold", visits.reduce((a, v) => a + (+v.cartons || 0), 0))}</tr><tr>${kpi("Owed by all shops", esc(owedTxt))}</tr></table>
  ${sec("Drivers", rows.length, rows.length ? `<table width="100%" cellspacing="0">${"<tr>" + th("Driver") + th("Vehicle") + th("Visited") + th("Cartons") + th("Sales") + th("Collected") + th("Tracking") + th("Location gaps") + "</tr>"}
    ${rows.map(x => "<tr>" + td(`<b>${esc(x.d.name)}</b>`) + td(esc(x.veh ? x.veh.plate : "—")) + td(`${x.done}/${x.planned}${x.n > x.done ? ` <span style="color:${MUTE}">(+${x.n - x.done})</span>` : ""}`) + td(x.ctn) + td(esc(x.sale)) + td(esc(x.col)) + td(esc(x.track)) + td(esc(x.gaps || "—"), x.gaps ? `color:${RED}` : "") + "</tr>").join("")}</table>` : list([]))}
  ${sec("Planned shops not visited", missed.length, list(missed.map(x => `<b>${esc(x.s.name || "?")}</b> · ${esc(x.s.zone || "")} · ${esc(x.d.name || "")}`)))}
  ${sec("Flagged entries (made away from the shop)", flagged.length, list(flagged.map(v => `<b>${esc(S(v.shopId).name)}</b> · ${esc(D(v.driverId).name)} · ${v.photoOld ? "old photo · " : ""}${v.dist == null ? "location unknown" : v.dist + " m from shop"} · ${esc(v.note || "")}`)))}
  ${sec("Unplanned visits", unplanned.length, list(unplanned.map(v => `<b>${esc(S(v.shopId).name)}</b> · ${esc(D(v.driverId).name)} · ${esc(v.time)}`)))}
  ${sec("Waiting for office action", pending.length + pb.length, list([...pending.map(s => `New shop: <b>${esc(s.name)}</b> (added by ${esc(D(s.addedBy).name)})`), ...pb.map(s => `Opening balance: <b>${esc(s.name)}</b> ${esc(money(s.proposedBalance.amount, s.proposedBalance.currency))} (entered by ${esc(D(s.proposedBalance.by).name)})`)]))}
  <p style="margin-top:26px;font-size:12px;color:${MUTE};border-top:1px solid ${LINE};padding-top:10px">Full details: <a href="https://msg-route-fleet.web.app" style="color:${RED}">msg-route-fleet.web.app</a>. Location gaps = more than ${GAP_MIN} minutes without a position during the working day.<br>MSG Group of Companies · automatic report</p></div>`;

const to = [...new Set([...OWNERS, ...users.filter(u => u.dailyReport && u.email && ["admin", "viewer", "office"].includes(u.role)).map(u => u.email.toLowerCase())])];
const subject = `MSG Daily report – ${prettyDay}: ${done}/${planned} shops, collected ${tot(visits, "collected")}`;
if (DRY) { (await import("node:fs")).writeFileSync("report.html", html.replace("cid:logo", "../app/img/msg-mark.png")); console.log(subject, "\nTo:", to.join(", ")); process.exit(0); }
if (!SMTP_USER || !SMTP_PASS) { console.log("REPORT_SMTP_USER / REPORT_SMTP_PASS not set - email not sent"); process.exit(0); }
const tx = nodemailer.createTransport({ service: "gmail", auth: { user: SMTP_USER, pass: SMTP_PASS } });
await tx.sendMail({ from: `"MSG Route & Fleet" <${SMTP_USER}>`, to: to.join(", "), subject, html,
  attachments: [{ filename: "msg.png", path: new URL("../app/img/msg-mark.png", import.meta.url).pathname, cid: "logo" }] });
console.log("Sent to", to.length, "recipients");
