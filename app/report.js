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

  // a location gap is more than 20 minutes without a position, not counting the midday break (12:00–16:00 by default)
  function gapsOutsideBreak(a, b, day, d) {
    const at = t => Date.parse(`${day}T${t}:00+03:00`), bs = at(d.breakFrom || "12:00"), be = at(d.breakTo || "16:00"), min = 20 * 60000;
    return [[a, Math.min(b, bs)], [Math.max(a, be), b]].filter(([x, y]) => y - x > min);
  }

  // ---- the route a driver took on one day: distance, moving time, stops and a map ----
  const hav = (a, b) => { const r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLo = (b.lng - a.lng) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) ** 2; return 2 * 6371000 * Math.asin(Math.sqrt(h)); };
  function routeStats(tr, vs, shopsById, day, d) {
    const pts = tr.filter(p => typeof p.lat === "number" && typeof p.lng === "number");
    if (!pts.length) return null;
    let m = 0, moving = 0;
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], dist = hav(a, b), dt = (b.at - a.at) / 1000;
      if (dt > 0 && dist / dt < 42) { m += dist; if (dist / dt > 1 && dt < 900) moving += dt; } }
    // a stop: 10 minutes or more within about 120 m of the same place
    const stops = []; let i = 0;
    while (i < pts.length) { let j = i; while (j + 1 < pts.length && hav(pts[i], pts[j + 1]) < 120) j++;
      if (pts[j].at - pts[i].at >= 10 * 60000) { const g = pts.slice(i, j + 1), lat = sum(g, p => p.lat) / g.length, lng = sum(g, p => p.lng) / g.length;
        const near = vs.find(v => { const s = shopsById[v.shopId]; const t = Date.parse(`${v.date}T${v.time}:00+03:00`);
          return (t >= pts[i].at - 10 * 60000 && t <= pts[j].at + 10 * 60000) || (s && s.lat && hav({ lat, lng }, s) < 150); });
        const bs = Date.parse(`${day}T${d.breakFrom || "12:00"}:00+03:00`), be = Date.parse(`${day}T${d.breakTo || "16:00"}:00+03:00`);
        stops.push({ lat, lng, from: pts[i].at, to: pts[j].at, shop: near ? (shopsById[near.shopId] || {}).name || "visit" : "", brk: pts[i].at >= bs && pts[j].at <= be }); i = j + 1; }
      else i++; }
    const dur = Math.max(0, pts[pts.length - 1].at - pts[0].at) / 1000;
    return { pts, km: Math.round(m / 100) / 10, moving: Math.round(moving / 60), stopped: Math.round(Math.max(0, dur - moving) / 60), stops };
  }
  const mins = n => n >= 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n} min`;
  // street map built from OpenStreetMap tiles with the route drawn on top (tiles are embedded by the report job)
  function routeMap(rt, vs, shopsById, d) {
    const W = 680, H = 400, pad = 40, marks = vs.map(v => shopsById[v.shopId]).filter(s => s && typeof s.lat === "number");
    const all = rt.pts.concat(marks);
    const wx = (lng, z) => (lng + 180) / 360 * 256 * 2 ** z, wy = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 256 * 2 ** z; };
    const la = all.map(p => p.lat), lo = all.map(p => p.lng);
    let z = 17; while (z > 10 && (wx(Math.max(...lo), z) - wx(Math.min(...lo), z) > W - 2 * pad || wy(Math.min(...la), z) - wy(Math.max(...la), z) > H - 2 * pad)) z--;
    const cx = (wx(Math.max(...lo), z) + wx(Math.min(...lo), z)) / 2, cy = (wy(Math.min(...la), z) + wy(Math.max(...la), z)) / 2, x0 = cx - W / 2, y0 = cy - H / 2;
    const X = p => (wx(p.lng, z) - x0).toFixed(1), Y = p => (wy(p.lat, z) - y0).toFixed(1);
    let tiles = "";
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + W) / 256); tx++) for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + H) / 256); ty++)
      tiles += `<image href="https://tile.openstreetmap.org/${z}/${tx}/${ty}.png" x="${(tx * 256 - x0).toFixed(1)}" y="${(ty * 256 - y0).toFixed(1)}" width="256" height="256"/>`;
    const line = rt.pts.map(p => X(p) + "," + Y(p)).join(" "), a = rt.pts[0], b = rt.pts[rt.pts.length - 1];
    const pin = (p, fill, txt) => `<circle cx="${X(p)}" cy="${Y(p)}" r="9" fill="${fill}" stroke="#fff" stroke-width="2"/><text x="${X(p)}" y="${(+Y(p) + 3.5).toFixed(1)}" font-size="10" font-weight="700" text-anchor="middle" fill="#fff">${txt}</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="border:1px solid #ddd;border-radius:2mm;background:#eef0f2" role="img" aria-label="Route map">${tiles}
      <polyline points="${line}" fill="none" stroke="#e31e24" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" opacity=".85"/>
      ${marks.map(s => `<circle cx="${X(s)}" cy="${Y(s)}" r="6" fill="#2e9d50" stroke="#fff" stroke-width="2"/>`).join("")}
      ${(() => { let slot = -1, last = null, g = "";   // a time label every 30 minutes along the route
        rt.pts.forEach(p => { const sl = Math.floor(p.at / 1800000); if (sl === slot) return; slot = sl; const x = +X(p), y = +Y(p);
          if (last && Math.hypot(x - last[0], y - last[1]) < 40) return; last = [x, y];
          g += `<circle cx="${x}" cy="${y}" r="2.6" fill="#b3261e"/><rect x="${(x + 5).toFixed(1)}" y="${(y - 17).toFixed(1)}" width="34" height="14" rx="3" fill="#fff" stroke="#e31e24" stroke-width="1"/><text x="${(x + 22).toFixed(1)}" y="${(y - 6.6).toFixed(1)}" font-size="9.5" font-weight="700" text-anchor="middle" fill="#b3261e">${hm(p.at, d.tz)}</text>`; });
        return g; })()}
      ${rt.stops.map((st, i) => pin(st, st.shop ? "#2e9d50" : "#e8a317", i + 1)).join("")}
      ${pin(a, "#1f6feb", "S")}${pin(b, "#222", "E")}
      <rect x="${W - 168}" y="${H - 16}" width="168" height="16" fill="#fff" opacity=".8"/><text x="${W - 4}" y="${H - 4}" font-size="10" text-anchor="end" fill="#333">© OpenStreetMap contributors</text></svg>`;
  }
  function routePage(d, R, p) {
    const rt = p.route, vs = p.vs.filter(v => v.date === R.from);
    return `<div class="pg brk">${header(d, "Route")}
      <h1>${esc(p.x.name)} – route</h1><p class="sub">${esc(fmtDay(R.from, { weekday: "long", day: "numeric", month: "long" }))} · tracked ${esc(p.track)}</p>
      <div class="kp"><div><small>Distance (about)</small><b>${rt.km} km</b></div><div><small>Moving</small><b>${esc(mins(rt.moving))}</b></div><div><small>Stopped</small><b>${esc(mins(rt.stopped))}</b></div><div><small>Shop visits</small><b>${vs.length}</b></div></div>
      ${routeMap(rt, vs, R.shopsById, d)}
      <p class="muted small">Red line = route, with the time every 30 minutes · <b style="color:#1f6feb">S</b> start · <b>E</b> end · green = shop visit · amber = stop with no visit recorded. Positions are saved every few minutes, so the line is approximate.</p>
      <h2>Stops of 10 minutes or more (${rt.stops.length})</h2>
      ${rt.stops.length ? `<table class="tight"><tr><th>#</th><th>From – to</th><th class="n">Length</th><th>What</th></tr>${rt.stops.map((st, i) => `<tr><td>${i + 1}</td><td>${hm(st.from, d.tz)} – ${hm(st.to, d.tz)}</td><td class="n">${esc(mins(Math.round((st.to - st.from) / 60000)))}</td><td>${st.shop ? "Shop visit: " + esc(st.shop) : st.brk ? "Midday break" : '<span class="neg">No visit recorded</span>'}</td></tr>`).join("")}</table>` : '<p class="muted">No stops of 10 minutes or more.</p>'}
      ${footer(d)}</div>`;
  }
  function compute(d) {
    const { from, to } = d, shopsById = {}, drvById = {};
    (d.shops || []).forEach(s => shopsById[s.id] = s); (d.drivers || []).forEach(x => drvById[x.id] = x);
    const inP = x => x.date >= from && x.date <= to;
    const allV = (d.visits || []).filter(inP);
    let visits = allV.filter(v => !v.void), routes = (d.routes || []).filter(inP), hand = (d.handovers || []).filter(inP);
    let fixes = allV.filter(v => v.void || (v.edits || []).length);
    if (d.driverId) { fixes = fixes.filter(v => v.driverId === d.driverId); visits = visits.filter(v => v.driverId === d.driverId); routes = routes.filter(r => r.driverId === d.driverId); hand = hand.filter(h => h.driverId === d.driverId); }
    const planned = sum(routes, r => (r.shopIds || []).length);
    const visitedPlanned = sum(routes, r => (r.shopIds || []).filter(id => visits.some(v => v.shopId === id && v.date === r.date)).length);
    const missed = routes.flatMap(r => (r.shopIds || []).filter(id => !visits.some(v => v.shopId === id && v.date === r.date)).map(id => ({ date: r.date, s: shopsById[id] || { name: "?" }, d: drvById[r.driverId] || {} })));
    const drivers = (d.drivers || []).filter(x => d.driverId ? x.id === d.driverId : (x.active !== false || visits.some(v => v.driverId === x.id)));
    const perDriver = drivers.map(x => {
      const vs = visits.filter(v => v.driverId === x.id), rs = routes.filter(r => r.driverId === x.id), hs = hand.filter(h => h.driverId === x.id);
      const col = byCur(vs, "collected"), handed = byCur(hs, "amount"), diff = {}; CUR.forEach(c => diff[c] = (col[c] || 0) - (handed[c] || 0));
      let track = "", gaps = [], route = null;
      if (d.tracks && from === to) {
        const tr = d.tracks.filter(p => p.driverId === x.id && p.date === from).sort((a, b) => a.at - b.at);
        if (tr.length) { route = routeStats(tr, vs, shopsById, from, d); track = hm(tr[0].at, d.tz) + "–" + hm(tr[tr.length - 1].at, d.tz); for (let i = 1; i < tr.length; i++) gapsOutsideBreak(tr[i - 1].at, tr[i].at, from, d).forEach(g => gaps.push(hm(g[0], d.tz) + "–" + hm(g[1], d.tz))); }
        else track = "No tracking";
      }
      return { x, vs, hs, n: vs.length, planned: sum(rs, r => (r.shopIds || []).length), done: sum(rs, r => (r.shopIds || []).filter(id => vs.some(v => v.shopId === id && v.date === r.date)).length),
        ctn: sum(vs, v => v.cartons), sale: byCur(vs, "sale"), col, handed, diff, track, gaps, route, flagged: vs.filter(v => v.flagged).length, unplanned: vs.filter(v => v.unplanned).length };
    }).filter(p => d.driverId || p.n || p.planned || p.hs.length || p.route);
    // chart range: the period, or the last 7 days for short periods
    const cFrom = daysBetween(from, to).length >= 7 ? from : addDays(to, -6);
    const cv = (d.visits || []).filter(v => v.date >= cFrom && v.date <= to && (!d.driverId || v.driverId === d.driverId));
    const trend = daysBetween(cFrom, to).map(day => { const x = cv.filter(v => v.date === day); return { day, sale: byCur(x, "sale").USD, col: byCur(x, "collected").USD, ctn: sum(x, v => v.cartons), n: x.length }; });
    const zones = (d.zones || []).map(z => { const x = visits.filter(v => (shopsById[v.shopId] || {}).zone === z); return { z, n: x.length, ctn: sum(x, v => v.cartons), sale: byCur(x, "sale"), col: byCur(x, "collected") }; });
    const active = (d.shops || []).filter(s => !s.status || s.status === "active");
    const owedAll = {}; CUR.forEach(c => owedAll[c] = sum(active, s => (s.balance || {})[c]));
    const owing = active.filter(s => CUR.some(c => +(s.balance || {})[c] > 0)).sort((a, b) => ((b.balance || {}).USD || 0) - ((a.balance || {}).USD || 0));
    const collected = byCur(visits, "collected"), handed = byCur(hand, "amount"), withDrivers = {}; CUR.forEach(c => withDrivers[c] = collected[c] - handed[c]);
    const routeKm = {}; perDriver.forEach(p => { if (p.route) routeKm[p.x.id + "|" + from] = p.route.km; });
    const R0 = { from, to, visits, routes, hand, fixes, planned, visitedPlanned, missed, perDriver, trend, zones, owedAll, owing, shopsById, drvById,
      sale: byCur(visits, "sale"), collected, handed, withDrivers, cartons: sum(visits, v => v.cartons),
      flagged: visits.filter(v => v.flagged), unplanned: visits.filter(v => v.unplanned),
      pending: (d.shops || []).filter(s => s.status === "pending"), proposed: (d.shops || []).filter(s => s.proposedBalance), routeKm };
    R0.ops = ops(d, R0);
    return R0;
  }


  /* ---------- store, fuel, no-sale reasons, return visits, exchange rate ---------- */
  const REASON = { owner: "Owner not available", closed: "Shop closed", stock: "Has enough stock", refused: "Not interested", other: "Other" };
  const SLOT = { time: "at a set time", morning: "in the morning", afternoon: "in the afternoon", call: "owner will call" };
  const addQ = (o, lines, k) => (lines || []).forEach(l => { o[l.id] = (o[l.id] || 0) + (+l[k || "qty"] || 0); });
  const addM = (o, m, sign) => Object.entries(m || {}).forEach(([id, q]) => { o[id] = (o[id] || 0) + (sign || 1) * (+q || 0); });
  // a return visit is closed by any later visit to the shop, or cancelled by the office
  function revState(r, visits, today) {
    const after = (visits || []).filter(v => !v.void && v.shopId === r.shopId && v.id !== r.visitId && (v.date > r.fromDate || (v.date === r.fromDate && (v.time || "") > (r.fromTime || ""))))
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
    if (r.status === "cancelled") return { st: "cancelled" };
    if (after) return { st: after.kind === "no-sale" ? "tried" : "done", v: after };
    if (r.slot === "call") return { st: "waiting" };
    return { st: r.date < today ? "missed" : "open" };
  }
  // fuel: km per litre between fill-ups for each vehicle, odometer against GPS distance, and the warning signs of misuse
  function fuel(d) {
    const from = d.from, to = d.to, odo = (d.odo || []).slice().sort((a, b) => a.at - b.at), vou = d.vouchers || [];
    const routeKm = d.routeKm || {};
    return (d.vehicles || []).map(v => {
      const rd = odo.filter(o => o.vehicleId === v.id), inP = rd.filter(o => o.date >= from && o.date <= to);
      const flags = [];
      for (let i = 1; i < rd.length; i++) if (+rd[i].km < +rd[i - 1].km && rd[i].date >= from && rd[i].date <= to) flags.push(`Odometer went backwards on ${rd[i].date}: ${rd[i - 1].km} → ${rd[i].km} km`);
      // overnight use: next morning's start reading is higher than the evening's end reading
      for (let i = 1; i < rd.length; i++) { const a = rd[i - 1], b = rd[i]; if (a.kind === "end" && b.kind === "start" && b.date > a.date && b.date >= from && b.date <= to && +b.km - +a.km > 2) flags.push(`${Math.round(+b.km - +a.km)} km driven after hours (end ${a.date} ${a.km} km → start ${b.date} ${b.km} km)`); }
      rd.filter(o => o.date >= from && o.date <= to).forEach(o => {
        if (o.dupPhoto) flags.push(`Odometer photo on ${o.date} is the same picture as one from ${o.dupPhoto.date} – reused photo`);
        if (o.dupSlip) flags.push(`Fuel slip photo on ${o.date} is the same picture as one from ${o.dupSlip.date} – reused slip`);
      });
      const fills = rd.filter(o => o.kind === "fuel").map(o => {
        const prev = rd.filter(x => x.kind === "fuel" && x.at < o.at).pop();
        const kmSince = prev ? +o.km - +prev.km : null;
        return { ...o, kmSince, kmL: prev && +o.litres > 0 && kmSince > 0 ? Math.round(kmSince / +o.litres * 10) / 10 : null, voucher: vou.find(x => x.id === o.voucherId) };
      });
      const withKmL = fills.filter(f => f.kmL), avg = withKmL.length >= 3 ? Math.round(sum(withKmL, f => f.kmL) / withKmL.length * 10) / 10 : null;
      const fillsP = fills.filter(f => f.date >= from && f.date <= to);
      fillsP.forEach(f => {
        if (f.voucher && +f.litres > +f.voucher.litres + 0.5) flags.push(`Fill-up on ${f.date} was ${f.litres} L, more than the voucher's ${f.voucher.litres} L (voucher ${f.voucher.no || ""})`);
        if (avg && f.kmL && f.kmL < avg * 0.75) flags.push(`Low fuel economy on ${f.date}: ${f.kmL} km/L against this vehicle's usual ${avg} km/L – possible fuel misuse`);
      });
      const vouP = vou.filter(x => x.vehicleId === v.id && x.date >= from && x.date <= to);
      vouP.filter(x => x.status !== "filled" && x.date < to).forEach(x => flags.push(`Voucher ${x.no || ""} (${x.litres} L, ${x.date}) not confirmed by the driver`));
      // odometer against GPS, day by day
      const days = {}; inP.forEach(o => { (days[o.date] = days[o.date] || []).push(o); });
      const daily = Object.entries(days).map(([day, l]) => { const ks = l.map(o => +o.km); const st = l.find(o => o.kind === "start"), en = l.filter(o => o.kind === "end").pop();
        const km = st && en ? Math.round(+en.km - +st.km) : null, drv = (l.find(o => o.driverId) || {}).driverId, gps = routeKm[drv + "|" + day];
        if (km != null && gps != null && Math.max(km, gps) > 5 && Math.abs(km - gps) > Math.max(5, 0.25 * Math.max(km, gps))) flags.push(`${day}: odometer shows ${km} km but GPS tracking shows ${gps} km`);
        return { day, km, gps, driverId: drv, missing: !st ? "start" : !en ? "end" : "" }; });
      const ks = inP.map(o => +o.km), kmOdo = ks.length > 1 ? Math.round(Math.max(...ks) - Math.min(...ks)) : 0;
      const litres = Math.round(sum(fillsP, f => f.litres) * 10) / 10, kmLp = sum(fillsP.filter(f => f.kmL), f => f.kmSince), lP = sum(fillsP.filter(f => f.kmL), f => f.litres);
      return { v, kmOdo, litres, kmL: lP ? Math.round(kmLp / lP * 10) / 10 : null, avg, fills: fillsP, vouchers: vouP, daily, flags, last: rd[rd.length - 1] || null };
    }).filter(x => x.kmOdo || x.litres || x.vouchers.length || x.daily.length || x.flags.length);
  }
  // store: what each driver took, sold and brought back, item by item
  function stockOf(d) {
    const items = (d.items || []), byId = {}; items.forEach(i => byId[i.id] = i);
    const loads = (d.loads || []).filter(l => l.date >= d.from && l.date <= d.to && (!d.driverId || l.driverId === d.driverId));
    const vs = (d.visits || []).filter(v => !v.void && v.date >= d.from && v.date <= d.to);
    const per = {};
    loads.forEach(l => { const k = l.driverId + "|" + l.date, p = per[k] || (per[k] = { driverId: l.driverId, date: l.date, issued: {}, returned: {}, sold: {}, loads: [], open: false });
      p.loads.push(l); if (l.issued) addM(p.issued, l.issued); if (l.returned) addM(p.returned, l.returned); if (["issued", "received"].includes(l.status)) p.open = true; });
    Object.values(per).forEach(p => { vs.filter(v => v.driverId === p.driverId && v.date === p.date).forEach(v => addQ(p.sold, v.lines));
      p.rows = [...new Set([...Object.keys(p.issued), ...Object.keys(p.sold), ...Object.keys(p.returned)])].map(id => {
        const iss = p.issued[id] || 0, sold = p.sold[id] || 0, ret = p.returned[id] || 0;
        return { id, item: byId[id] || { name: "?" }, iss, sold, ret, diff: p.open ? null : iss - sold - ret };
      });
      p.short = p.rows.filter(r => r.diff != null && r.diff !== 0); });
    const movements = (d.stock || []).filter(m => m.date >= d.from && m.date <= d.to).sort((a, b) => a.at - b.at);
    const low = items.filter(i => i.active !== false && i.low != null && i.low !== "" && (+i.stock || 0) <= +i.low);
    return { items, byId, per: Object.values(per).sort((a, b) => (a.date + a.driverId).localeCompare(b.date + b.driverId)), loads, movements, low };
  }
  function ops(d, R) {
    const today = d.today || d.to, visits = d.visits || [];
    const nos = R.visits.filter(v => v.kind === "no-sale"), reasons = {};
    nos.forEach(v => { const k = v.reason || "unknown"; reasons[k] = (reasons[k] || 0) + 1; });
    const revs = (d.revisits || []).map(r => ({ ...r, s: revState(r, visits, today) }));
    const booked = revs.filter(r => r.date > d.to && r.s.st === "open" || r.slot === "call" && r.s.st === "waiting");
    const missed = revs.filter(r => r.s.st === "missed" && r.date >= d.from && r.date <= d.to);
    const callOwner = revs.filter(r => r.callOwner && ["open", "missed", "waiting"].includes(r.s.st));
    const rates = (d.rates || []).slice().sort((a, b) => b.at - a.at), rate = rates[0] || null;
    const ratesP = rates.filter(r => r.date >= d.from && r.date <= d.to);
    const away = R.visits.filter(v => v.ownerAway);
    return { nos, reasons, booked, missed, callOwner, rate, ratesP, away, st: stockOf(d), fu: fuel({ ...d, routeKm: R.routeKm }) };
  }
  const qtyTxt = (m, byId) => Object.entries(Array.isArray(m) ? Object.fromEntries(m.map(x => [x.id, x.qty])) : m || {}).filter(([, q]) => +q).map(([id, q]) => `${q} × ${(byId[id] || { name: "?" }).name}`).join(", ") || "—";
  function opsPage(d, R, title) {
    const O = R.ops, st = O.st;
    if (!O.nos.length && !O.booked.length && !O.missed.length && !st.per.length && !st.movements.length && !O.fu.length && !st.low.length && !O.ratesP.length && !O.away.length) return "";
    const drv = id => esc((R.drvById[id] || {}).name || "?"), shop = id => esc((R.shopsById[id] || {}).name || "?"), who = m => `${esc(m.by || "?")}${m.override ? " <span class=\"tag\">office override</span>" : ""}`;
    const tbl = (head, rows, empty) => rows.length ? `<table class="tight"><tr>${head.map(h => `<th${h[0] === "#" ? ' class="n"' : ""}>${h.replace(/^#/, "")}</th>`).join("")}</tr>${rows.join("")}</table>` : `<p class="muted">${empty || "None."}</p>`;
    return `<div class="pg brk">${header(d, title)}
      <h2>Exchange rate</h2><p>${O.rate ? `1 USD = <b>${(+O.rate.rate).toLocaleString("en")} SLSH</b>, set by ${esc(O.rate.by)} on ${esc(fmtDay(O.rate.date, { day: "numeric", month: "short", year: "numeric" }))}${O.rate.note ? ` (${esc(O.rate.note)})` : ""}. Shilling amounts are converted to USD at the rate in force when they were recorded; each record keeps its own rate.` : "No exchange rate set."}
        ${O.ratesP.length > 1 ? `<br><span class="muted">Rate changes this period: ${O.ratesP.map(r => `${(+r.rate).toLocaleString("en")} by ${esc(r.by)} (${esc(fmtDay(r.date))})`).join(" · ")}</span>` : ""}</p>
      <h2>Store and van stock</h2>
      ${tbl(["Date", "Driver", "Item", "#Taken", "#Sold", "#Returned", "#Difference", "Issued by · received back by"], st.per.flatMap(p => p.rows.map((r, i) => `<tr><td>${i ? "" : esc(fmtDay(p.date, { weekday: "short", day: "numeric" }))}</td><td>${i ? "" : drv(p.driverId)}</td><td>${esc(r.item.name)}</td><td class="n">${r.iss}</td><td class="n">${r.sold}</td><td class="n">${r.ret}</td>
        <td class="n ${r.diff ? "neg" : ""}">${r.diff == null ? '<span class="muted">not returned yet</span>' : r.diff > 0 ? r.diff + " missing" : r.diff < 0 ? -r.diff + " extra" : "0 ✓"}</td><td>${i ? "" : p.loads.map(l => `${l.issuedBy ? esc(l.issuedBy) + (l.issueOverride ? " (office override)" : "") : "not issued"} · ${l.returnedBy ? esc(l.returnedBy) + (l.returnOverride ? " (office override)" : "") : "—"}${l.approvedBy ? `<br><span class="muted">approved by ${esc(l.approvedBy)}</span>` : ""}`).join("<br>")}</td></tr>`)), "No loads taken from the store in this period.")}
      ${st.movements.length ? `<h3>Stock in and stock counts</h3>${tbl(["Date", "Type", "Items", "By", "Note"], st.movements.map(m => `<tr><td>${esc(fmtDay(m.date))}</td><td>${m.type === "in" ? "Stock in" : "Stock count"}</td><td>${esc(m.type === "in" ? qtyTxt(m.lines, st.byId) : Object.entries(m.counted || {}).map(([id, q]) => `${(st.byId[id] || {}).name || "?"} ${q} (was ${(m.before || {})[id] ?? "?"})`).join(", "))}</td><td>${who(m)}</td><td>${esc(m.note || m.reason || "")}</td></tr>`))}` : ""}
      <h3>In the store now${st.low.length ? ` · <span class="neg">${st.low.length} low</span>` : ""}</h3>${tbl(["Item", "Unit", "#Price", "#On hand"], st.items.filter(i => i.active !== false).map(i => `<tr><td>${esc(i.name)}</td><td>${esc(i.unit || "")}</td><td class="n">${money(i.price, "USD")}</td><td class="n ${st.low.includes(i) ? "neg" : ""}">${+i.stock || 0}${st.low.includes(i) ? " · low" : ""}</td></tr>`), "No items set up yet.")}
      <h2>Fuel and odometer</h2>
      ${tbl(["Vehicle", "#Km (odometer)", "#Litres filled", "#Km per litre", "#Usual km/L", "Warnings"], O.fu.map(f => `<tr><td><b>${esc(f.v.plate)}</b></td><td class="n">${f.kmOdo}</td><td class="n">${f.litres}</td><td class="n">${f.kmL ?? "—"}</td><td class="n">${f.avg ?? "—"}</td><td>${f.flags.length ? f.flags.map(x => `<span class="neg">⚑ ${esc(x)}</span>`).join("<br>") : '<span class="muted">none</span>'}${f.daily.filter(x => x.missing).map(x => `<br><span class="muted">${esc(x.day)}: no ${x.missing} reading</span>`).join("")}</td></tr>`), "No fuel vouchers or odometer readings in this period.")}
      <h2>Visits with no sale (${O.nos.length})</h2>
      ${O.nos.length ? `<p>${Object.entries(O.reasons).map(([k, n]) => `${esc(REASON[k] || "No reason given")}: <b>${n}</b>`).join(" · ")}</p>` : '<p class="muted">None.</p>'}
      ${O.away.length ? `<h3>Goods or cash received by someone other than the owner (${O.away.length})</h3>${tbl(["Date", "Shop", "Driver", "Received by", "#Value", "#Cash"], O.away.map(v => `<tr><td>${esc(fmtDay(v.date))} ${esc(v.time || "")}</td><td>${shop(v.shopId)}</td><td>${drv(v.driverId)}</td><td><b>${esc(v.receivedBy || "?")}</b></td><td class="n">${money(v.sale, "USD")}</td><td class="n">${money(v.collected, "USD")}</td></tr>`))}` : ""}
      <h2>Return visits</h2>
      <h3>Booked for later (${O.booked.length})</h3>${tbl(["Shop", "When", "Booked by", "Attempts"], O.booked.map(r => `<tr><td><b>${shop(r.shopId)}</b></td><td>${r.slot === "call" ? "Owner will call" : esc(fmtDay(r.date, { weekday: "short", day: "numeric", month: "short" })) + " " + esc(r.slot === "time" ? r.time || "" : SLOT[r.slot] || "")}</td><td>${drv(r.driverId)}</td><td class="n">${r.attempts || 1}</td></tr>`))}
      <h3>Missed (${O.missed.length})</h3>${tbl(["Shop", "Was due", "Booked by"], O.missed.map(r => `<tr><td><b>${shop(r.shopId)}</b></td><td class="neg">${esc(fmtDay(r.date, { weekday: "short", day: "numeric" }))} ${esc(r.time || SLOT[r.slot] || "")}</td><td>${drv(r.driverId)}</td></tr>`))}
      ${O.callOwner.length ? `<h3 class="neg">Office to call the owner (${O.callOwner.length})</h3>${tbl(["Shop", "Phone", "Failed attempts"], O.callOwner.map(r => `<tr><td><b>${shop(r.shopId)}</b></td><td>${esc((R.shopsById[r.shopId] || {}).phone || "—")}</td><td class="n">${r.attempts || 3}</td></tr>`))}` : ""}
      ${footer(d)}</div>`;
  }

  // plain-language status for each driver and the whole team
  const list3 = a => a.length <= 3 ? a.join(", ") : a.slice(0, 3).join(", ") + " and " + (a.length - 3) + " more";
  function driverNotes(R, p, d) {
    const out = [], warn = [];
    const rl = p.route ? `Tracked ${p.track}, drove about ${p.route.km} km (moving ${mins(p.route.moving)})${p.route.stops.filter(x => !x.shop && !x.brk).length ? `; ${p.route.stops.filter(x => !x.shop && !x.brk).length} stop(s) with no visit recorded` : ""}.` : "";
    if (!p.planned && !p.n) return { ok: true, lines: [rl ? rl + " No route planned and no visits recorded." : "No route planned and no visits."] };
    if (rl) out.push(rl);
    const missed = R.missed.filter(m => m.d && m.d.id === p.x.id).map(m => m.s.name);
    if (p.planned) out.push(`Visited ${p.done} of ${p.planned} planned shops${missed.length ? ` – not visited: ${list3([...new Set(missed)])}` : " – all planned shops visited"}.`);
    else out.push(`${p.n} visits with no planned route.`);
    if (p.unplanned) warn.push(`${p.unplanned} unplanned visit${p.unplanned > 1 ? "s" : ""} (shop not on the route)`);
    const far = p.vs.filter(v => v.flagged && v.dist != null && v.dist > (d.radius || 100)), unk = p.vs.filter(v => v.flagged && v.dist == null), old = p.vs.filter(v => v.photoOld);
    if (far.length) warn.push(`${far.length} visit${far.length > 1 ? "s" : ""} recorded away from the shop (${list3(far.map(v => `${(R.shopsById[v.shopId] || {}).name || "?"} ${v.dist} m`))})`);
    if (unk.length) warn.push(`${unk.length} visit${unk.length > 1 ? "s" : ""} with no GPS position`);
    const dupP = p.vs.filter(v => v.dupPhoto);
    if (dupP.length) warn.push(`${dupP.length} photo${dupP.length > 1 ? "s" : ""} already used for an earlier visit (${list3(dupP.map(v => `${(R.shopsById[v.shopId] || {}).name || "?"} = ${(R.shopsById[v.dupPhoto.shopId] || {}).name || "?"} ${v.dupPhoto.date}`))})`);
    const other = p.vs.filter(v => v.flagged && !far.includes(v) && !unk.includes(v) && !v.photoOld && !v.dupPhoto);
    if (other.length) warn.push(`${other.length} other flagged visit${other.length > 1 ? "s" : ""}`);
    if (old.length) warn.push(`${old.length} old photo${old.length > 1 ? "s" : ""} (taken earlier, not at the visit)`);
    if (p.gaps && p.gaps.length) warn.push(`location gaps ${p.gaps.join(", ")}`);
    const disp = p.hs.filter(h => h.disputed), unc = p.hs.filter(h => h.confirmed === false && !h.disputed);
    disp.forEach(h => warn.push(`disputes the cash recorded on ${h.date} (${money(h.amount, h.currency)}): "${h.disputeNote || ""}"`));
    if (unc.length) out.push(`${unc.length} cash handover${unc.length > 1 ? "s" : ""} not yet confirmed by the driver.`);
    const fx = (R.fixes || []).filter(v => v.driverId === p.x.id);
    if (fx.length) warn.push(`${fx.length} visit${fx.length > 1 ? "s" : ""} corrected or cancelled by the office`);
    if (p.track === "No tracking" && p.n) warn.push("no location tracking received");
    const O = R.ops || {};
    ((O.st || {}).per || []).filter(x => x.driverId === p.x.id).forEach(x => { x.short.forEach(r => warn.push(`${r.diff > 0 ? r.diff + " missing" : -r.diff + " extra"}: ${r.item.name} (took ${r.iss}, sold ${r.sold}, returned ${r.ret}) on ${x.date}`)); if (x.open && x.date < (d.today || R.to)) warn.push(`load of ${x.date} not yet returned to the store`); });
    (O.fu || []).forEach(f => f.daily.filter(x => x.driverId === p.x.id && x.missing).forEach(x => out.push(`No ${x.missing}-of-day odometer reading for ${f.v.plate} on ${x.day}.`)));
    const nosD = (O.nos || []).filter(v => v.driverId === p.x.id); if (nosD.length) out.push(`${nosD.length} visit${nosD.length > 1 ? "s" : ""} with no sale (${[...new Set(nosD.map(v => (REASON[v.reason] || "no reason").toLowerCase()))].join(", ")}).`);
    const misR = (O.missed || []).filter(r => r.driverId === p.x.id); if (misR.length) warn.push(`${misR.length} booked return visit${misR.length > 1 ? "s" : ""} missed`);
    const owe = CUR.filter(c => p.diff[c] > 0.009), over = CUR.filter(c => p.diff[c] < -0.009);
    const colT = curTxt(p.col);
    if (!CUR.some(c => p.col[c])) out.push("No cash collected.");
    else if (owe.length) warn.push(`${owe.map(c => money(p.diff[c], c)).join(" + ")} of ${colT} collected not yet handed in`);
    else if (over.length) out.push(`Collected ${colT}; handed in more than collected (${over.map(c => money(-p.diff[c], c)).join(" + ")}), likely cash from an earlier day.`);
    else out.push(`Collected ${colT}; all handed in.`);
    return { ok: !warn.length, lines: out.concat(warn.map(w => "⚑ " + w[0].toUpperCase() + w.slice(1) + ".")) };
  }
  function overall(R) {
    const act = R.perDriver.filter(p => p.n).length, pct = R.planned ? Math.round(R.visitedPlanned / R.planned * 100) : null;
    const owe = CUR.filter(c => R.withDrivers[c] > 0.009);
    return `${act} driver${act === 1 ? "" : "s"} active. ${R.planned ? `${R.visitedPlanned} of ${R.planned} planned shops visited (${pct}%)` : "No routes planned"}; ${R.cartons} cartons sold; ${curTxt(R.collected)} collected${owe.length ? `, of which ${owe.map(c => money(R.withDrivers[c], c)).join(" + ")} is not yet handed in` : CUR.some(c => R.collected[c]) ? ", all handed in" : ""}.`
      + (R.flagged.length || R.unplanned.length ? ` ${R.flagged.length} flagged and ${R.unplanned.length} unplanned visit${R.unplanned.length === 1 ? "" : "s"} to check.` : " No flagged visits.");
  }
  const FLAGS = [
    ["Flagged", "The visit was saved more than 100 m from the shop, or the phone had no GPS position. The driver may not have been at the shop."],
    ["Unplanned", "The shop was not on the driver's route that day. Fine if agreed with the office."],
    ["Old photo", "The shop photo was taken more than 15 minutes before the visit was saved, for example picked from the gallery."],
    ["Location gap", "No position was received from the driver's phone for more than 20 minutes during working hours (phone off, location switched off or no signal). The midday break, 12:00–4:00 pm, is not counted."],
    ["Not handed in", "Cash collected from shops that has not yet been recorded as received at the office."],
    ["Not visited", "A shop on the planned route with no visit recorded that day."]];
  const legend = () => `<h2>What the flags mean</h2><table class="lg">${FLAGS.map(f => `<tr><td style="width:24%"><span class="tag" style="margin:0">${f[0]}</span></td><td>${f[1]}</td></tr>`).join("")}</table>`;
  const notesHtml = n => `<ul class="nl">${n.lines.map(l => `<li class="${l.startsWith("⚑") ? "w" : ""}">${esc(l.replace(/^⚑ /, ""))}</li>`).join("")}</ul>`;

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
.rpt .sum{background:#f6f6f7;border-radius:2mm;padding:3mm 4mm;margin:2mm 0}.rpt .sum p{margin:0 0 2mm;font-weight:700}
.rpt .drv{display:grid;grid-template-columns:32mm 1fr;gap:3mm;padding:2mm 0;border-top:1px solid ${LINE}}.rpt .drv b i{display:inline-block;width:2.4mm;height:2.4mm;border-radius:50%;margin-right:1.5mm;background:${OK}}.rpt .drv b i.w{background:${RED}}
.rpt .lg td{padding:1mm 1.5mm;font-size:10px}
.rpt .nl{margin:0;padding-left:4mm}.rpt .nl li{margin:0 0 .6mm}.rpt .nl li.w{color:${RED}}.rpt .nl li.w::marker{content:"⚑ "}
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

  function driverSheet(d, R, p, brk, last) {
    const long = daysBetween(R.from, R.to).length > 7;
    const days = daysBetween(R.from, R.to).map(day => { const vs = p.vs.filter(v => v.date === day), rs = R.routes.filter(r => r.driverId === p.x.id && r.date === day), hs = p.hs.filter(h => h.date === day);
      return { day, planned: sum(rs, r => (r.shopIds || []).length), n: vs.length, ctn: sum(vs, v => v.cartons), sale: byCur(vs, "sale"), col: byCur(vs, "collected"), handed: byCur(hs, "amount") }; }).filter(x => x.n || x.planned || CUR.some(c => x.handed[c]));
    const veh = (d.vehicles || []).find(v => v.id === p.x.vehicleId);
    return `<div class="pg${brk ? " brk" : ""}">${header(d, "Driver sheet")}
      <h1>${esc(p.x.name)}</h1><p class="sub">${esc([p.x.phone, veh ? "Vehicle " + veh.plate : ""].filter(Boolean).join(" · "))}</p>
      <div class="kp"><div><small>Shops visited / planned</small><b>${p.done} / ${p.planned}</b></div><div><small>All visits</small><b>${p.n}</b></div><div><small>Cartons sold</small><b>${p.ctn}</b></div><div><small>Sales</small><b>${esc(curTxt(p.sale))}</b></div>
        <div class="hl"><small>Cash collected</small><b>${esc(curTxt(p.col))}</b></div><div><small>Handed in to office</small><b>${esc(curTxt(p.handed))}</b></div><div class="${CUR.some(c => p.diff[c] > 0) ? "rd" : ""}"><small>Still with driver</small><b>${CUR.filter(c => p.diff[c]).map(c => money(p.diff[c], c)).join(" + ") || "$0"}</b></div><div><small>Flagged / unplanned</small><b>${p.flagged} / ${p.unplanned}</b></div></div>
      <h2>Status</h2>${notesHtml(driverNotes(R, p, d))}
      ${p.track ? `<p class="muted">Tracking: ${esc(p.track)}${p.gaps.length ? ` · <span class="neg">gaps ${esc(p.gaps.join(", "))}</span>` : ""}</p>` : ""}
      ${days.length > 1 ? `<h2>Day by day</h2><table><tr><th>Day</th><th class="n">Planned</th><th class="n">Visits</th><th class="n">Cartons</th><th class="n">Sales</th><th class="n">Collected</th><th class="n">Handed in</th></tr>
        ${days.map(x => `<tr><td>${esc(fmtDay(x.day, { weekday: "short", day: "numeric", month: "short" }))}</td><td class="n">${x.planned}</td><td class="n">${x.n}</td><td class="n">${x.ctn}</td><td class="n">${esc(curTxt(x.sale))}</td><td class="n">${esc(curTxt(x.col))}</td><td class="n">${esc(curTxt(x.handed))}</td></tr>`).join("")}</table>` : ""}
      ${!long ? `<h2>Visits</h2><table><tr><th>Day / time</th><th>Shop</th><th>Type</th><th class="n">Cartons</th><th class="n">Sale</th><th class="n">Collected</th><th>Check</th></tr>
        ${p.vs.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).map(v => `<tr><td>${esc(R.from === R.to ? v.time : fmtDay(v.date, { weekday: "short", day: "numeric" }) + " " + v.time)}</td><td>${esc((R.shopsById[v.shopId] || {}).name || "?")}</td><td>${esc(v.kind || "")}</td><td class="n">${+v.cartons || 0}</td><td class="n">${esc(money(v.sale, v.currency))}</td><td class="n">${esc(money(v.collected, v.currency))}</td>
          <td>${v.dist == null ? "—" : esc(v.dist + " m")}${v.flagged ? '<span class="tag">flagged</span>' : ""}${v.unplanned ? '<span class="tag">unplanned</span>' : ""}${v.photoOld ? '<span class="tag">old photo</span>' : ""}${v.note ? `<br><span class="muted">${esc(v.note)}</span>` : ""}</td></tr>`).join("") || '<tr><td colspan="7" class="muted">No visits.</td></tr>'}</table>` : ""}
      ${last ? legend() : ""}${footer(d)}</div>`;
  }

  // a clear notice when nothing happened, and when the system is still waiting for drivers and shops to be added
  function quiet(d, R) {
    const none = !R.perDriver.some(p => p.n) && !CUR.some(c => R.handed[c]);
    if (!none) return null;
    const tracked = R.perDriver.filter(p => p.route).map(p => p.x.name);
    const nd = (d.drivers || []).filter(x => x.active !== false).length, ns = (d.shops || []).filter(s => s.status !== "pending").length, nv = (d.vehicles || []).length;
    const span = { daily: "this day", weekly: "this week", monthly: "this month" }[d.kind] || "this period";
    const head = `No activity recorded for ${span}: no shop visits, sales or cash handovers.`;
    const setup = nd <= 1 || ns < 10 || !nv;
    const body = setup ? `The system is not in daily use yet. Registered so far: ${nd} driver${nd === 1 ? "" : "s"}, ${ns} shop${ns === 1 ? "" : "s"} and ${nv} vehicle${nv === 1 ? "" : "s"}. Drivers, vehicles and shops still need to be added (onboarding) and drivers need to start using the app; activity will appear here from then on.`
      : `${nd} drivers, ${ns} shops and ${nv} vehicles are registered, but nothing was recorded. Check that drivers are signing in to the app and that routes are planned.`;
    return { head, body: body + (tracked.length ? ` Location tracking was recorded for ${tracked.join(", ")}; see the route map in the PDF.` : ""), setup };
  }
  function build(d) {
    const R = compute(d), kind = d.kind || "custom", title = TITLE[kind] || TITLE.custom;
    if (d.driverId) { const p = R.perDriver[0]; return { css: CSS, stats: R, html: `<div class="rpt">${p ? driverSheet(d, R, p, false) : `<div class="pg">${header(d, "Driver sheet")}<p>No activity.</p></div>`}</div>` }; }
    const list = (items, empty) => items.length ? `<table>${items.join("")}</table>` : `<p class="muted">${empty || "None."}</p>`;
    const cashRows = R.perDriver.map(p => `<tr><td><b>${esc(p.x.name)}</b></td><td class="n">${esc(curTxt(p.col))}</td><td class="n">${esc(curTxt(p.handed))}</td><td class="n">${diffCell(p.diff)}</td></tr>`).join("");
    const main = `<div class="pg">${header(d, title)}
      <h1>${esc(title.replace(" report", ""))} <em>activity</em></h1><p class="sub">${esc(rangeTxt(R.from, R.to))} · Hargeisa · all drivers</p>
      ${d.updateNote ? `<div style="border:1.5px solid #1f6feb;background:#eef5ff;border-radius:2mm;padding:3mm 4mm;margin:3mm 0"><b style="font-size:11pt">Updated report – final figures</b><p style="margin:1.5mm 0 0">${esc(d.updateNote)}</p></div>` : ""}
      ${(q => q ? `<div style="border:1.5px solid #e8a317;background:#fff8e6;border-radius:2mm;padding:3mm 4mm;margin:3mm 0"><b style="font-size:11pt">${esc(q.head)}</b><p style="margin:1.5mm 0 0">${esc(q.body)}</p></div>` : "")(quiet(d, R))}
      <div class="kp"><div><small>Shops visited / planned</small><b>${R.visitedPlanned} / ${R.planned}</b></div><div><small>Sales</small><b>${esc(curTxt(R.sale))}</b></div><div class="hl"><small>Cash collected</small><b>${esc(curTxt(R.collected))}</b></div><div><small>Cartons sold</small><b>${R.cartons}</b></div>
        <div><small>Handed in to office</small><b>${esc(curTxt(R.handed))}</b></div><div class="${CUR.some(c => R.withDrivers[c] > 0) ? "rd" : ""}"><small>Cash still with drivers</small><b>${CUR.filter(c => R.withDrivers[c]).map(c => money(R.withDrivers[c], c)).join(" + ") || "$0"}</b></div><div><small>Owed by all shops (now)</small><b>${esc(curTxt(R.owedAll))}</b></div><div><small>Flagged / unplanned visits</small><b>${R.flagged.length} / ${R.unplanned.length}</b></div></div>
      <h2>Summary</h2><div class="sum"><p>${esc(overall(R))}</p>
        ${R.perDriver.map(p => { const n = driverNotes(R, p, d); return `<div class="drv"><b><i class="${n.ok ? "" : "w"}"></i>${esc(p.x.name)}</b>${notesHtml(n)}</div>`; }).join("") || '<p class="muted">No driver activity.</p>'}</div>
      <h2>Trend${R.trend.length > 1 ? `: ${esc(rangeTxt(R.trend[0].day, R.trend[R.trend.length - 1].day))}` : ""}</h2>${chart(R.trend)}
      <h2>Drivers</h2><table><tr><th>Driver</th><th class="n">Visited / planned</th><th class="n">Cartons</th><th class="n">Sales</th><th class="n">Collected</th>${d.tracks && R.from === R.to ? "<th>Tracking</th>" : ""}</tr>
        ${R.perDriver.map(p => `<tr><td><b>${esc(p.x.name)}</b>${p.flagged ? `<span class="tag">${p.flagged} flagged</span>` : ""}</td><td class="n">${p.done} / ${p.planned}${p.n > p.done ? ` <span class="muted">(+${p.n - p.done})</span>` : ""}</td><td class="n">${p.ctn}</td><td class="n">${esc(curTxt(p.sale))}</td><td class="n">${esc(curTxt(p.col))}</td>${d.tracks && R.from === R.to ? `<td>${esc(p.track)}${p.gaps.length ? `<br><span class="neg">gaps ${esc(p.gaps.join(", "))}</span>` : ""}</td>` : ""}</tr>`).join("") || '<tr><td colspan="6" class="muted">No driver activity.</td></tr>'}</table>
      ${footer(d)}</div>
    <div class="pg brk">${header(d, title)}
      <h2>Cash reconciliation</h2><p class="muted" style="margin:0 0 1mm">Cash collected from shops compared with cash handed in at the office for the same period. Red = still with the driver.</p>
      <table><tr><th>Driver</th><th class="n">Collected</th><th class="n">Handed in</th><th class="n">Difference</th></tr>${cashRows}
        <tr class="tot"><td>Total</td><td class="n">${esc(curTxt(R.collected))}</td><td class="n">${esc(curTxt(R.handed))}</td><td class="n">${diffCell(R.withDrivers)}</td></tr></table>
      <div class="two"><div><h2>By zone</h2><table><tr><th>Zone</th><th class="n">Visits</th><th class="n">Cartons</th><th class="n">Collected</th></tr>${R.zones.map(z => `<tr><td>${esc(z.z)}</td><td class="n">${z.n}</td><td class="n">${z.ctn}</td><td class="n">${esc(curTxt(z.col))}</td></tr>`).join("")}</table></div>
        <div><h2>Shops that owe the most <span class="muted">(${R.owing.length})</span></h2>${list(R.owing.slice(0, 12).map(s => `<tr><td>${esc(s.name)}<br><span class="muted">${esc(s.zone || "")}</span></td><td class="n neg">${esc(curTxt(s.balance || {}))}</td></tr>`), "No outstanding balances.")}</div></div>
      <h2>Planned shops not visited (${R.missed.length})</h2>${list(R.missed.slice(0, 40).map(m => `<tr><td>${esc(fmtDay(m.date, { weekday: "short", day: "numeric" }))}</td><td><b>${esc(m.s.name)}</b></td><td>${esc(m.s.zone || "")}</td><td>${esc(m.d.name || "")}</td></tr>`))}
      <h2>Flagged and unplanned visits (${R.flagged.length + R.unplanned.filter(v => !v.flagged).length})</h2>${list([...R.flagged, ...R.unplanned.filter(v => !v.flagged)].slice(0, 40).map(v => `<tr><td>${esc(fmtDay(v.date, { weekday: "short", day: "numeric" }))} ${esc(v.time)}</td><td><b>${esc((R.shopsById[v.shopId] || {}).name || "?")}</b></td><td>${esc((R.drvById[v.driverId] || {}).name || "")}</td><td>${v.flagged ? (v.dist == null ? "location unknown" : esc(v.dist + " m from shop")) : ""}${v.photoOld ? '<span class="tag">old photo</span>' : ""}${v.unplanned ? '<span class="tag">unplanned</span>' : ""}${v.note ? `<br><span class="muted">${esc(v.note)}</span>` : ""}</td></tr>`))}
      ${(R.fixes || []).length ? `<h2>Corrected or cancelled by the office (${R.fixes.length})</h2><table class="tight"><tr><th>Visit</th><th>Driver</th><th>Change</th><th>Reason · by</th></tr>${R.fixes.map(v => { const e = (v.edits || [])[(v.edits || []).length - 1] || {}, b = e.before || {};
        return `<tr><td>${esc(fmtDay(v.date, { day: "numeric", month: "short" }))} ${esc(v.time || "")}<br><b>${esc((R.shopsById[v.shopId] || {}).name || "?")}</b></td><td>${esc((R.drvById[v.driverId] || {}).name || "")}</td>
          <td>${v.void ? '<span class="neg">Cancelled</span>' : `Sale ${money(b.sale, v.currency)} → ${money(v.sale, v.currency)}<br>Cash ${money(b.collected, v.currency)} → ${money(v.collected, v.currency)}${(+b.cartons || 0) !== (+v.cartons || 0) ? `<br>Cartons ${b.cartons || 0} → ${v.cartons || 0}` : ""}`}</td><td>${esc(e.reason || v.reason || "")}<br><span class="muted">${esc(e.by || "")}</span></td></tr>`; }).join("")}</table>` : ""}
      <h2>Waiting for office action (${R.pending.length + R.proposed.length})</h2>${list([...R.pending.map(s => `<tr><td>New shop</td><td><b>${esc(s.name)}</b></td><td>added by ${esc((R.drvById[s.addedBy] || {}).name || "?")}</td></tr>`), ...R.proposed.map(s => `<tr><td>Opening balance</td><td><b>${esc(s.name)}</b> ${esc(money(s.proposedBalance.amount, s.proposedBalance.currency))}</td><td>entered by ${esc((R.drvById[s.proposedBalance.by] || {}).name || "?")}</td></tr>`)])}
      ${footer(d)}</div>
    ${opsPage(d, R, title)}
    ${(() => { const ds = R.perDriver.filter(p => p.n || p.planned || p.route); return ds.length ? ds.map((p, i) => driverSheet(d, R, p, true, i === ds.length - 1) + (p.route && R.from === R.to ? routePage(d, R, p) : "")).join("") : `<div class="pg brk">${header(d, title)}${legend()}${footer(d)}</div>`; })()}`;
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
      ${d.updateNote ? `<div style="border:2px solid #1f6feb;background:#eef5ff;border-radius:6px;padding:12px 14px;margin:8px 0 6px"><b style="font-size:15px">Updated report – final figures</b><p style="font-size:13px;margin:6px 0 0">${esc(d.updateNote)}</p></div>` : ""}
      ${(q => q ? `<div style="border:2px solid #e8a317;background:#fff8e6;border-radius:6px;padding:12px 14px;margin:8px 0 6px"><b style="font-size:15px">${esc(q.head)}</b><p style="font-size:13px;margin:6px 0 0">${esc(q.body)}</p></div>` : "")(quiet(d, R))}
      <table width="100%" cellspacing="5"><tr>${kpi("Shops visited / planned", `${R.visitedPlanned} / ${R.planned}`)}${kpi("Sales", esc(curTxt(R.sale)))}${kpi("Cash collected", esc(curTxt(R.collected)), 1)}${kpi("Cartons sold", R.cartons)}</tr>
        <tr>${kpi("Handed in to office", esc(curTxt(R.handed)))}${kpi("Cash still with drivers", CUR.filter(c => R.withDrivers[c]).map(c => money(R.withDrivers[c], c)).join(" + ") || "$0")}${kpi("Owed by all shops", esc(curTxt(R.owedAll)))}${kpi("Flagged / unplanned", `${R.flagged.length} / ${R.unplanned.length}`)}</tr></table>
      <h3 style="margin:18px 0 6px;font-size:14px">Summary</h3><p style="font-size:13px;margin:0 0 6px"><b>${esc(overall(R))}</b></p>
      ${R.perDriver.map(p => { const n = driverNotes(R, p, d); return `<p style="font-size:13px;margin:0 0 6px"><b style="color:${n.ok ? OK : RED}">● ${esc(p.x.name)}:</b> ${n.lines.map(l => l.startsWith("⚑") ? `<span style="color:${RED}">${esc(l)}</span>` : esc(l)).join(" ")}</p>`; }).join("")}
      <h3 style="margin:18px 0 6px;font-size:14px">Trend <span style="font-weight:400;color:${MUTE};font-size:12px">grey = sales, red = cash collected (USD)</span></h3><table width="100%" cellspacing="0">${bars}</table>
      <h3 style="margin:18px 0 6px;font-size:14px">Drivers and cash</h3><table width="100%" cellspacing="0"><tr>${th("Driver")}${th("Visited")}${th("Cartons")}${th("Collected")}${th("Handed in")}${th("Difference")}</tr>
        ${R.perDriver.map(p => "<tr>" + td(`<b>${esc(p.x.name)}</b>${p.gaps.length ? `<br><span style="color:${RED};font-size:11px">location gaps ${esc(p.gaps.join(", "))}</span>` : ""}`) + td(`${p.done}/${p.planned}`) + td(p.ctn) + td(esc(curTxt(p.col))) + td(esc(curTxt(p.handed))) + td(CUR.filter(c => p.diff[c]).map(c => money(p.diff[c], c)).join(" + ") || "0", CUR.some(c => p.diff[c] > 0) ? `color:${RED};font-weight:700` : `color:${OK}`) + "</tr>").join("") || `<tr>${td("No driver activity.")}</tr>`}</table>
      <p style="font-size:13px;margin:14px 0 0">Planned shops not visited: <b>${R.missed.length}</b> · Waiting for office approval: <b>${R.pending.length + R.proposed.length}</b></p>
      ${(O => { const sh = O.st.per.reduce((a, x) => a + x.short.length, 0), ff = O.fu.reduce((a, f) => a + f.flags.length, 0);
        return `<p style="font-size:13px;margin:6px 0 0">Store: <b style="color:${sh ? RED : INK}">${sh} stock difference${sh === 1 ? "" : "s"}</b>${O.st.low.length ? ` · <b style="color:${RED}">${O.st.low.length} item(s) low in the store</b>` : ""} · Fuel warnings: <b style="color:${ff ? RED : INK}">${ff}</b> · No-sale visits: <b>${O.nos.length}</b> · Return visits booked: <b>${O.booked.length}</b>${O.missed.length ? `, missed: <b style="color:${RED}">${O.missed.length}</b>` : ""}${O.callOwner.length ? ` · Owners to call: <b style="color:${RED}">${O.callOwner.length}</b>` : ""}${O.rate ? ` · Rate: 1 USD = ${(+O.rate.rate).toLocaleString("en")} SLSH` : ""}</p>`; })(R.ops)}
      <p style="margin-top:22px;font-size:12px;color:${MUTE};border-top:1px solid ${LINE};padding-top:8px">Open the system: <a href="${esc(d.appUrl || "https://msg-route-fleet.web.app")}" style="color:${RED}">${esc((d.appUrl || "https://msg-route-fleet.web.app").replace("https://", ""))}</a> · MSG Group of Companies · automatic report</p></div>`;
    const q = quiet(d, R);
    const subject = `MSG ${title}${d.updateNote ? " (updated, final)" : ""} – ${rangeTxt(R.from, R.to)}: ` + (q ? `no activity recorded${q.setup ? " (onboarding pending)" : ""}` : `${R.visitedPlanned}/${R.planned} shops, collected ${curTxt(R.collected)}`);
    return { html, subject, stats: R };
  }

  const api = { build, email, period, addDays, rangeTxt, TITLE, fuel, stockOf, revState, REASON, SLOT };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MSGReport = api;
})(typeof window !== "undefined" ? window : globalThis);
