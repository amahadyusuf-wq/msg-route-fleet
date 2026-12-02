/* MSG Route & Fleet — shared report builder.
   Used by the web app (Reports tab, Print / PDF) and by the scheduled email job (daily, weekly, monthly PDF).
   No dependencies: plain data in, HTML out. */
(function (root) {
  const RED = "#e31e24", INK = "#23262b", MUTE = "#6b7280", LINE = "#e5e7eb", OK = "#1d7a4f";
  const esc = v => String(v == null ? "" : v).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const money = (n, c) => c === "SLSH" ? "SLSH " + Math.round(+n || 0).toLocaleString("en") : (n < 0 ? "-$" : "$") + Math.abs(+n || 0).toLocaleString("en", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const CUR = ["USD", "SLSH"];
  const addDays = (d, n) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const daysBetween = (a, b) => { const out = []; for (let d = a; d <= b && out.length < 400; d = addDays(d, 1)) out.push(d); return out; };
  const fmtDay = (d, o) => new Intl.DateTimeFormat("en-GB", Object.assign({ timeZone: "UTC" }, o || { day: "numeric", month: "short" })).format(new Date(d + "T12:00:00Z"));
  const hm = (ms, tz) => new Intl.DateTimeFormat("en-GB", { timeZone: tz || "Africa/Mogadishu", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
  const byCur = (list, key) => { const o = {}; CUR.forEach(c => o[c] = 0); list.forEach(v => { const c = v.currency || "USD"; o[c] = (o[c] || 0) + (+v[key] || 0); }); return o; };
  const curTxt = o => CUR.filter(c => o[c]).map(c => money(o[c], c)).join(" + ") || "$0";
  const sum = (l, f) => l.reduce((a, x) => a + (+f(x) || 0), 0);

  // period helpers: the MSG work week ends on Thursday (Friday is the weekend), so a week runs Friday – Thursday
  function period(kind, ref) {
    if (kind === "weekly") { const wd = new Date(ref + "T12:00:00Z").getUTCDay(); const from = addDays(ref, -((wd + 2) % 7)); return { from, to: addDays(from, 6) }; }
    if (kind === "monthly") { const from = ref.slice(0, 8) + "01"; const n = new Date(Date.UTC(+ref.slice(0, 4), +ref.slice(5, 7), 0)).getUTCDate(); return { from, to: ref.slice(0, 8) + String(n).padStart(2, "0") }; }
    return { from: ref, to: ref };
  }
  const TITLE = { daily: "Daily report", weekly: "Weekly report", monthly: "Monthly report", custom: "Activity report" };

  function compute(d) {
    const { from, to } = d, shopsById = {}, drvById = {};
    (d.shops || []).forEach(s => shopsById[s.id] = s); (d.drivers || []).forEach(x => drvById[x.id] = x);
    const inP = x => x.date >= from && x.date <= to;
    let visits = (d.visits || []).filter(inP), routes = (d.routes || []).filter(inP), hand = (d.handovers || []).filter(inP);
    if (d.driverId) { visits = visits.filter(v => v.driverId === d.driverId); routes = routes.filter(r => r.driverId === d.driverId); hand = hand.filter(h => h.driverId === d.driverId); }
    const planned = sum(routes, r => (r.shopIds || []).length);
    const visitedPlanned = sum(routes, r => (r.shopIds || []).filter(id => visits.some(v => v.shopId === id && v.date === r.date)).length);
    const missed = routes.flatMap(r => (r.shopIds || []).filter(id => !visits.some(v => v.shopId === id && v.date === r.date)).map(id => ({ date: r.date, s: shopsById[id] || { name: "?" }, d: drvById[r.driverId] || {} })));
    const drivers = (d.drivers || []).filter(x => d.driverId ? x.id === d.driverId : (x.active !== false || visits.some(v => v.driverId === x.id)));
    const perDriver = drivers.map(x => {
      const vs = visits.filter(v => v.driverId === x.id), rs = routes.filter(r => r.driverId === x.id), hs = hand.filter(h => h.driverId === x.id);
      const col = byCur(vs, "collected"), handed = byCur(hs, "amount"), diff = {}; CUR.forEach(c => diff[c] = (col[c] || 0) - (handed[c] || 0));
      let track = "", gaps = [];
      if (d.tracks && from === to) {
        const tr = d.tracks.filter(p => p.driverId === x.id && p.date === from).sort((a, b) => a.at - b.at);
        if (tr.length) { track = hm(tr[0].at, d.tz) + "–" + hm(tr[tr.length - 1].at, d.tz); for (let i = 1; i < tr.length; i++) if (tr[i].at - tr[i - 1].at > 20 * 60000) gaps.push(hm(tr[i - 1].at, d.tz) + "–" + hm(tr[i].at, d.tz)); }
        else track = "No tracking";
      }
      return { x, vs, hs, n: vs.length, planned: sum(rs, r => (r.shopIds || []).length), done: sum(rs, r => (r.shopIds || []).filter(id => vs.some(v => v.shopId === id && v.date === r.date)).length),
        ctn: sum(vs, v => v.cartons), sale: byCur(vs, "sale"), col, handed, diff, track, gaps, flagged: vs.filter(v => v.flagged).length, unplanned: vs.filter(v => v.unplanned).length };
    }).filter(p => d.driverId || p.n || p.planned || p.hs.length);
    // chart range: the period, or the last 7 days for short periods
    const cFrom = daysBetween(from, to).length >= 7 ? from : addDays(to, -6);
    const cv = (d.visits || []).filter(v => v.date >= cFrom && v.date <= to && (!d.driverId || v.driverId === d.driverId));
    const trend = daysBetween(cFrom, to).map(day => { const x = cv.filter(v => v.date === day); return { day, sale: byCur(x, "sale").USD, col: byCur(x, "collected").USD, ctn: sum(x, v => v.cartons), n: x.length }; });
    const zones = (d.zones || []).map(z => { const x = visits.filter(v => (shopsById[v.shopId] || {}).zone === z); return { z, n: x.length, ctn: sum(x, v => v.cartons), sale: byCur(x, "sale"), col: byCur(x, "collected") }; });
    const active = (d.shops || []).filter(s => !s.status || s.status === "active");
    const owedAll = {}; CUR.forEach(c => owedAll[c] = sum(active, s => (s.balance || {})[c]));
    const owing = active.filter(s => CUR.some(c => +(s.balance || {})[c] > 0)).sort((a, b) => ((b.balance || {}).USD || 0) - ((a.balance || {}).USD || 0));
    const collected = byCur(visits, "collected"), handed = byCur(hand, "amount"), withDrivers = {}; CUR.forEach(c => withDrivers[c] = collected[c] - handed[c]);
    return { from, to, visits, routes, hand, planned, visitedPlanned, missed, perDriver, trend, zones, owedAll, owing, shopsById, drvById,
      sale: byCur(visits, "sale"), collected, handed, withDrivers, cartons: sum(visits, v => v.cartons),
      flagged: visits.filter(v => v.flagged), unplanned: visits.filter(v => v.unplanned),
      pending: (d.shops || []).filter(s => s.status === "pending"), proposed: (d.shops || []).filter(s => s.proposedBalance) };
  }

  const CSS = `
.rpt{font-family:Arial,Helvetica,sans-serif;color:${INK};font-size:11.5px;line-height:1.4}
.rpt .pg{background:#fff;padding:14mm 13mm;margin:0 auto 6mm;max-width:210mm;box-sizing:border-box}
.rpt .hd{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid ${RED};padding-bottom:3mm;margin-bottom:5mm}
.rpt .hd .wm{display:flex;align-items:center;gap:3mm}.rpt .hd img{width:12mm;height:12mm}
.rpt .hd b{font-size:15px;color:${RED};display:block;letter-spacing:.5px}.rpt .hd span{font-size:10px;color:${MUTE}}
.rpt .hd .rt{text-align:right;font-size:10px;color:${MUTE}}.rpt .hd .rt b{color:${INK};font-size:12px}
.rpt h1{font-size:20px;margin:0 0 1mm}.rpt h1 em{color:${RED};font-style:normal}
.rpt h2{font-size:13px;margin:6mm 0 2mm;padding-left:2.5mm;border-left:3px solid ${RED}}
.rpt .sub{color:${MUTE};margin:0 0 4mm}
.rpt .kp{display:grid;grid-template-columns:repeat(4,1fr);gap:2.5mm;margin:3mm 0}
.rpt .kp div{background:#f6f6f7;border-radius:2mm;padding:2.5mm 3mm}.rpt .kp small{display:block;color:${MUTE};font-size:9.5px}
.rpt .kp b{font-size:14px}.rpt .kp .hl{background:${INK};color:#fff}.rpt .kp .hl small{color:#cfd2d6}.rpt .kp .rd{background:#fdecec}.rpt .kp .rd b{color:${RED}}
.rpt table{width:100%;border-collapse:collapse;margin:1mm 0 2mm}.rpt th{text-align:left;font-size:9.5px;text-transform:uppercase;letter-spacing:.3px;color:${MUTE};border-bottom:1.5px solid ${INK};padding:1.5mm}
.rpt td{border-bottom:1px solid ${LINE};padding:1.5mm;vertical-align:top}.rpt .n{text-align:right;white-space:nowrap}.rpt .neg{color:${RED};font-weight:700}.rpt .pos{color:${OK}}
.rpt tr.tot td{font-weight:700;border-top:1.5px solid ${INK}}
.rpt .tag{display:inline-block;font-size:9px;padding:0 1.5mm;border-radius:1mm;background:#fdecec;color:${RED};margin-left:1mm}
.rpt .muted{color:${MUTE}}.rpt .two{display:grid;grid-template-columns:1fr 1fr;gap:6mm}
.rpt .legend{font-size:9.5px;color:${MUTE}}.rpt .legend i{display:inline-block;width:3mm;height:3mm;margin:0 1mm 0 3mm;vertical-align:-.4mm}
.rpt .ft{margin-top:6mm;padding-top:2mm;border-top:1px solid ${LINE};font-size:9px;color:${MUTE};display:flex;justify-content:space-between}
.rpt .brk{page-break-before:always;break-before:page}
@media screen{.rpt .pg{box-shadow:0 1px 6px rgba(0,0,0,.12);border-radius:6px}}
@media (max-width:640px){.rpt .pg{padding:5mm 4mm}.rpt .kp{grid-template-columns:repeat(2,1fr)}.rpt .two{grid-template-columns:1fr}.rpt table{font-size:10.5px}}
@media print{.rpt .pg{padding:0;margin:0;max-width:none;box-shadow:none}}
@page{size:A4;margin:12mm 12mm 14mm}`;

  function chart(trend) {
    const W = 680, H = 190, P = { l: 44, r: 8, t: 10, b: 30 }, n = trend.length || 1;
    const max = Math.max(1, ...trend.map(t => Math.max(t.sale, t.col)));
    const step = Math.pow(10, Math.floor(Math.log10(max))); const top = Math.ceil(max / step) * step;
    const y = v => P.t + (H - P.t - P.b) * (1 - v / top), bw = (W - P.l - P.r) / n, w = Math.max(2, Math.min(18, bw * .36));
    let g = "";
    for (let i = 0; i <= 4; i++) { const v = top * i / 4, yy = y(v); g += `<line x1="${P.l}" x2="${W - P.r}" y1="${yy}" y2="${yy}" stroke="${LINE}"/><text x="${P.l - 4}" y="${yy + 3}" font-size="9" text-anchor="end" fill="${MUTE}">${v >= 1000 ? (v / 1000).toFixed(v % 1000 ? 1 : 0) + "k" : Math.round(v)}</text>`; }
    const every = Math.ceil(n / 15);
    trend.forEach((t, i) => {
      const cx = P.l + bw * i + bw / 2;
      g += `<rect x="${cx - w - .5}" y="${y(t.sale)}" width="${w}" height="${H - P.b - y(t.sale)}" fill="#b9bdc4"><title>${esc(t.day)} sales ${money(t.sale, "USD")}</title></rect>`;
      g += `<rect x="${cx + .5}" y="${y(t.col)}" width="${w}" height="${H - P.b - y(t.col)}" fill="${RED}"><title>${esc(t.day)} collected ${money(t.col, "USD")}</title></rect>`;
      if (i % every === 0) g += `<text x="${cx}" y="${H - P.b + 12}" font-size="9" text-anchor="middle" fill="${MUTE}">${esc(fmtDay(t.day, n > 8 ? { day: "numeric" } : { weekday: "short", day: "numeric" }))}</text>`;
      if (n <= 14 && t.ctn) g += `<text x="${cx}" y="${H - P.b + 23}" font-size="8.5" text-anchor="middle" fill="${INK}">${t.ctn} ctn</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Sales and cash collected per day">${g}</svg>
      <div class="legend"><i style="background:#b9bdc4"></i>Sales (USD)<i style="background:${RED}"></i>Cash collected (USD)${n <= 14 ? " · cartons sold under each day" : ""}</div>`;
  }

  function header(d, title) {
    return `<div class="hd"><div class="wm">${d.logo ? `<img src="${esc(d.logo)}" alt="">` : ""}<div><b>MSG GROUP</b><span>Of Companies · Route &amp; Fleet</span></div></div>
      <div class="rt"><b>${esc(title)}</b><br>${esc(rangeTxt(d.from, d.to))}</div></div>`;
  }
  const rangeTxt = (a, b) => a === b ? fmtDay(a, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : fmtDay(a, { day: "numeric", month: "short" }) + " – " + fmtDay(b, { day: "numeric", month: "short", year: "numeric" });
  const footer = d => `<div class="ft"><span>MSG Group of Companies · Route &amp; Fleet Visibility System</span><span>Generated ${esc(new Intl.DateTimeFormat("en-GB", { timeZone: d.tz || "Africa/Mogadishu", dateStyle: "medium", timeStyle: "short" }).format(new Date(d.generatedAt || Date.now())))}</span></div>`;
  const diffCell = o => { const t = CUR.filter(c => o[c]).map(c => `<span class="${o[c] > 0 ? "neg" : "pos"}">${money(o[c], c)}</span>`).join("<br>"); return t || '<span class="pos">0</span>'; };

  function driverSheet(d, R, p, brk) {
    const long = daysBetween(R.from, R.to).length > 7;
    const days = daysBetween(R.from, R.to).map(day => { const vs = p.vs.filter(v => v.date === day), rs = R.routes.filter(r => r.driverId === p.x.id && r.date === day), hs = p.hs.filter(h => h.date === day);
      return { day, planned: sum(rs, r => (r.shopIds || []).length), n: vs.length, ctn: sum(vs, v => v.cartons), sale: byCur(vs, "sale"), col: byCur(vs, "collected"), handed: byCur(hs, "amount") }; }).filter(x => x.n || x.planned || CUR.some(c => x.handed[c]));
    const veh = (d.vehicles || []).find(v => v.id === p.x.vehicleId);
    return `<div class="pg${brk ? " brk" : ""}">${header(d, "Driver sheet")}
      <h1>${esc(p.x.name)}</h1><p class="sub">${esc([p.x.phone, veh ? "Vehicle " + veh.plate : ""].filter(Boolean).join(" · "))}</p>
      <div class="kp"><div><small>Shops visited / planned</small><b>${p.done} / ${p.planned}</b></div><div><small>All visits</small><b>${p.n}</b></div><div><small>Cartons sold</small><b>${p.ctn}</b></div><div><small>Sales</small><b>${esc(curTxt(p.sale))}</b></div>
        <div class="hl"><small>Cash collected</small><b>${esc(curTxt(p.col))}</b></div><div><small>Handed in to office</small><b>${esc(curTxt(p.handed))}</b></div><div class="${CUR.some(c => p.diff[c] > 0) ? "rd" : ""}"><small>Still with driver</small><b>${CUR.filter(c => p.diff[c]).map(c => money(p.diff[c], c)).join(" + ") || "$0"}</b></div><div><small>Flagged / unplanned</small><b>${p.flagged} / ${p.unplanned}</b></div></div>
      ${p.track ? `<p class="muted">Tracking: ${esc(p.track)}${p.gaps.length ? ` · <span class="neg">gaps ${esc(p.gaps.join(", "))}</span>` : ""}</p>` : ""}
      ${days.length > 1 ? `<h2>Day by day</h2><table><tr><th>Day</th><th class="n">Planned</th><th class="n">Visits</th><th class="n">Cartons</th><th class="n">Sales</th><th class="n">Collected</th><th class="n">Handed in</th></tr>
        ${days.map(x => `<tr><td>${esc(fmtDay(x.day, { weekday: "short", day: "numeric", month: "short" }))}</td><td class="n">${x.planned}</td><td class="n">${x.n}</td><td class="n">${x.ctn}</td><td class="n">${esc(curTxt(x.sale))}</td><td class="n">${esc(curTxt(x.col))}</td><td class="n">${esc(curTxt(x.handed))}</td></tr>`).join("")}</table>` : ""}
      ${!long ? `<h2>Visits</h2><table><tr><th>Day / time</th><th>Shop</th><th>Type</th><th class="n">Cartons</th><th class="n">Sale</th><th class="n">Collected</th><th>Check</th></tr>
        ${p.vs.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).map(v => `<tr><td>${esc(R.from === R.to ? v.time : fmtDay(v.date, { weekday: "short", day: "numeric" }) + " " + v.time)}</td><td>${esc((R.shopsById[v.shopId] || {}).name || "?")}</td><td>${esc(v.kind || "")}</td><td class="n">${+v.cartons || 0}</td><td class="n">${esc(money(v.sale, v.currency))}</td><td class="n">${esc(money(v.collected, v.currency))}</td>
          <td>${v.dist == null ? "—" : esc(v.dist + " m")}${v.flagged ? '<span class="tag">flagged</span>' : ""}${v.unplanned ? '<span class="tag">unplanned</span>' : ""}${v.photoOld ? '<span class="tag">old photo</span>' : ""}${v.note ? `<br><span class="muted">${esc(v.note)}</span>` : ""}</td></tr>`).join("") || '<tr><td colspan="7" class="muted">No visits.</td></tr>'}</table>` : ""}
      ${footer(d)}</div>`;
  }

  function build(d) {
    const R = compute(d), kind = d.kind || "custom", title = TITLE[kind] || TITLE.custom;
    if (d.driverId) { const p = R.perDriver[0]; return { css: CSS, stats: R, html: `<div class="rpt">${p ? driverSheet(d, R, p, false) : `<div class="pg">${header(d, "Driver sheet")}<p>No activity.</p></div>`}</div>` }; }
    const list = (items, empty) => items.length ? `<table>${items.join("")}</table>` : `<p class="muted">${empty || "None."}</p>`;
    const cashRows = R.perDriver.map(p => `<tr><td><b>${esc(p.x.name)}</b></td><td class="n">${esc(curTxt(p.col))}</td><td class="n">${esc(curTxt(p.handed))}</td><td class="n">${diffCell(p.diff)}</td></tr>`).join("");
    const main = `<div class="pg">${header(d, title)}
      <h1>${esc(title.replace(" report", ""))} <em>activity</em></h1><p class="sub">${esc(rangeTxt(R.from, R.to))} · Hargeisa · all drivers</p>
      <div class="kp"><div><small>Shops visited / planned</small><b>${R.visitedPlanned} / ${R.planned}</b></div><div><small>Sales</small><b>${esc(curTxt(R.sale))}</b></div><div class="hl"><small>Cash collected</small><b>${esc(curTxt(R.collected))}</b></div><div><small>Cartons sold</small><b>${R.cartons}</b></div>
        <div><small>Handed in to office</small><b>${esc(curTxt(R.handed))}</b></div><div class="${CUR.some(c => R.withDrivers[c] > 0) ? "rd" : ""}"><small>Cash still with drivers</small><b>${CUR.filter(c => R.withDrivers[c]).map(c => money(R.withDrivers[c], c)).join(" + ") || "$0"}</b></div><div><small>Owed by all shops (now)</small><b>${esc(curTxt(R.owedAll))}</b></div><div><small>Flagged / unplanned visits</small><b>${R.flagged.length} / ${R.unplanned.length}</b></div></div>
      <h2>Trend${R.trend.length > 1 ? `: ${esc(rangeTxt(R.trend[0].day, R.trend[R.trend.length - 1].day))}` : ""}</h2>${chart(R.trend)}
      <h2>Drivers</h2><table><tr><th>Driver</th><th class="n">Visited / planned</th><th class="n">Cartons</th><th class="n">Sales</th><th class="n">Collected</th>${d.tracks && R.from === R.to ? "<th>Tracking</th>" : ""}</tr>
        ${R.perDriver.map(p => `<tr><td><b>${esc(p.x.name)}</b>${p.flagged ? `<span class="tag">${p.flagged} flagged</span>` : ""}</td><td class="n">${p.done} / ${p.planned}${p.n > p.done ? ` <span class="muted">(+${p.n - p.done})</span>` : ""}</td><td class="n">${p.ctn}</td><td class="n">${esc(curTxt(p.sale))}</td><td class="n">${esc(curTxt(p.col))}</td>${d.tracks && R.from === R.to ? `<td>${esc(p.track)}${p.gaps.length ? `<br><span class="neg">gaps ${esc(p.gaps.join(", "))}</span>` : ""}</td>` : ""}</tr>`).join("") || '<tr><td colspan="6" class="muted">No driver activity.</td></tr>'}</table>
      <h2>Cash reconciliation</h2><p class="muted" style="margin:0 0 1mm">Cash collected from shops compared with cash handed in at the office for the same period. Red = still with the driver.</p>
      <table><tr><th>Driver</th><th class="n">Collected</th><th class="n">Handed in</th><th class="n">Difference</th></tr>${cashRows}
        <tr class="tot"><td>Total</td><td class="n">${esc(curTxt(R.collected))}</td><td class="n">${esc(curTxt(R.handed))}</td><td class="n">${diffCell(R.withDrivers)}</td></tr></table>
      ${footer(d)}</div>
    <div class="pg brk">${header(d, title)}
      <div class="two"><div><h2>By zone</h2><table><tr><th>Zone</th><th class="n">Visits</th><th class="n">Cartons</th><th class="n">Collected</th></tr>${R.zones.map(z => `<tr><td>${esc(z.z)}</td><td class="n">${z.n}</td><td class="n">${z.ctn}</td><td class="n">${esc(curTxt(z.col))}</td></tr>`).join("")}</table></div>
        <div><h2>Shops that owe the most <span class="muted">(${R.owing.length})</span></h2>${list(R.owing.slice(0, 12).map(s => `<tr><td>${esc(s.name)}<br><span class="muted">${esc(s.zone || "")}</span></td><td class="n neg">${esc(curTxt(s.balance || {}))}</td></tr>`), "No outstanding balances.")}</div></div>
      <h2>Planned shops not visited (${R.missed.length})</h2>${list(R.missed.slice(0, 40).map(m => `<tr><td>${esc(fmtDay(m.date, { weekday: "short", day: "numeric" }))}</td><td><b>${esc(m.s.name)}</b></td><td>${esc(m.s.zone || "")}</td><td>${esc(m.d.name || "")}</td></tr>`))}
      <h2>Flagged and unplanned visits (${R.flagged.length + R.unplanned.filter(v => !v.flagged).length})</h2>${list([...R.flagged, ...R.unplanned.filter(v => !v.flagged)].slice(0, 40).map(v => `<tr><td>${esc(fmtDay(v.date, { weekday: "short", day: "numeric" }))} ${esc(v.time)}</td><td><b>${esc((R.shopsById[v.shopId] || {}).name || "?")}</b></td><td>${esc((R.drvById[v.driverId] || {}).name || "")}</td><td>${v.flagged ? (v.dist == null ? "location unknown" : esc(v.dist + " m from shop")) : ""}${v.photoOld ? '<span class="tag">old photo</span>' : ""}${v.unplanned ? '<span class="tag">unplanned</span>' : ""}${v.note ? `<br><span class="muted">${esc(v.note)}</span>` : ""}</td></tr>`))}
      <h2>Waiting for office action (${R.pending.length + R.proposed.length})</h2>${list([...R.pending.map(s => `<tr><td>New shop</td><td><b>${esc(s.name)}</b></td><td>added by ${esc((R.drvById[s.addedBy] || {}).name || "?")}</td></tr>`), ...R.proposed.map(s => `<tr><td>Opening balance</td><td><b>${esc(s.name)}</b> ${esc(money(s.proposedBalance.amount, s.proposedBalance.currency))}</td><td>entered by ${esc((R.drvById[s.proposedBalance.by] || {}).name || "?")}</td></tr>`)])}
      ${footer(d)}</div>
    ${R.perDriver.filter(p => p.n || p.planned).map(p => driverSheet(d, R, p, true)).join("")}`;
    return { css: CSS, stats: R, html: `<div class="rpt">${main}</div>` };
  }

  // compact HTML for the email body (table-based so it renders in Gmail and Outlook)
  function email(d) {
    const R = compute(d), kind = d.kind || "daily", title = TITLE[kind];
    const kpi = (l, v, hl) => `<td style="padding:10px;background:${hl ? INK : "#f6f6f7"};color:${hl ? "#fff" : INK};border-radius:6px;width:25%"><div style="font-size:11px;color:${hl ? "#cfd2d6" : MUTE}">${l}</div><div style="font-size:17px;font-weight:700">${v}</div></td>`;
    const th = h => `<th style="text-align:left;padding:6px;border-bottom:2px solid ${INK};font-size:11px;color:${MUTE}">${h}</th>`;
    const td = (v, x) => `<td style="padding:6px;border-bottom:1px solid ${LINE};font-size:13px;${x || ""}">${v}</td>`;
    const max = Math.max(1, ...R.trend.map(t => Math.max(t.sale, t.col)));
    const bars = R.trend.map(t => `<tr><td style="font-size:11px;color:${MUTE};padding:2px 6px 2px 0;white-space:nowrap">${esc(fmtDay(t.day, { weekday: "short", day: "numeric" }))}</td>
      <td style="width:100%;padding:2px 0"><div style="background:#b9bdc4;height:7px;width:${Math.max(1, Math.round(t.sale / max * 100))}%"></div><div style="background:${RED};height:7px;width:${Math.max(1, Math.round(t.col / max * 100))}%;margin-top:1px"></div></td>
      <td style="font-size:11px;padding:2px 0 2px 6px;white-space:nowrap">${esc(money(t.col, "USD"))} · ${t.ctn} ctn</td></tr>`).join("");
    const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:720px;margin:auto;color:${INK}">
      <table width="100%" style="border-bottom:3px solid ${RED};padding-bottom:8px"><tr><td>${d.logoCid ? `<img src="cid:${d.logoCid}" width="40" style="vertical-align:middle"> ` : ""}<b style="font-size:16px;color:${RED};vertical-align:middle">MSG GROUP</b></td><td style="text-align:right;font-size:12px;color:${MUTE}">Route &amp; Fleet · ${esc(title)}</td></tr></table>
      <h2 style="margin:14px 0 2px">${esc(title)} – ${esc(rangeTxt(R.from, R.to))}</h2><p style="color:${MUTE};font-size:13px;margin:0 0 10px">The full branded report with charts, cash reconciliation and a sheet for each driver is attached as a PDF.</p>
      <table width="100%" cellspacing="5"><tr>${kpi("Shops visited / planned", `${R.visitedPlanned} / ${R.planned}`)}${kpi("Sales", esc(curTxt(R.sale)))}${kpi("Cash collected", esc(curTxt(R.collected)), 1)}${kpi("Cartons sold", R.cartons)}</tr>
        <tr>${kpi("Handed in to office", esc(curTxt(R.handed)))}${kpi("Cash still with drivers", CUR.filter(c => R.withDrivers[c]).map(c => money(R.withDrivers[c], c)).join(" + ") || "$0")}${kpi("Owed by all shops", esc(curTxt(R.owedAll)))}${kpi("Flagged / unplanned", `${R.flagged.length} / ${R.unplanned.length}`)}</tr></table>
      <h3 style="margin:18px 0 6px;font-size:14px">Trend <span style="font-weight:400;color:${MUTE};font-size:12px">grey = sales, red = cash collected (USD)</span></h3><table width="100%" cellspacing="0">${bars}</table>
      <h3 style="margin:18px 0 6px;font-size:14px">Drivers and cash</h3><table width="100%" cellspacing="0"><tr>${th("Driver")}${th("Visited")}${th("Cartons")}${th("Collected")}${th("Handed in")}${th("Difference")}</tr>
        ${R.perDriver.map(p => "<tr>" + td(`<b>${esc(p.x.name)}</b>${p.gaps.length ? `<br><span style="color:${RED};font-size:11px">location gaps ${esc(p.gaps.join(", "))}</span>` : ""}`) + td(`${p.done}/${p.planned}`) + td(p.ctn) + td(esc(curTxt(p.col))) + td(esc(curTxt(p.handed))) + td(CUR.filter(c => p.diff[c]).map(c => money(p.diff[c], c)).join(" + ") || "0", CUR.some(c => p.diff[c] > 0) ? `color:${RED};font-weight:700` : `color:${OK}`) + "</tr>").join("") || `<tr>${td("No driver activity.")}</tr>`}</table>
      <p style="font-size:13px;margin:14px 0 0">Planned shops not visited: <b>${R.missed.length}</b> · Waiting for office approval: <b>${R.pending.length + R.proposed.length}</b></p>
      <p style="margin-top:22px;font-size:12px;color:${MUTE};border-top:1px solid ${LINE};padding-top:8px">Open the system: <a href="${esc(d.appUrl || "https://msg-route-fleet.web.app")}" style="color:${RED}">${esc((d.appUrl || "https://msg-route-fleet.web.app").replace("https://", ""))}</a> · MSG Group of Companies · automatic report</p></div>`;
    const subject = `MSG ${title} – ${rangeTxt(R.from, R.to)}: ${R.visitedPlanned}/${R.planned} shops, collected ${curTxt(R.collected)}`;
    return { html, subject, stats: R };
  }

  const api = { build, email, period, addDays, rangeTxt, TITLE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MSGReport = api;
})(typeof window !== "undefined" ? window : globalThis);
