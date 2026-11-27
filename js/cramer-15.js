/* Inc 14: Inverse Cramer tab. Spec: (internal spec) (approved Nov 26 2026, option B).
   Port of Dashboard Designer's prototype (internal spec)
   (shared/ic.js + app.js), scoped to #tab-cramer.
   Inc 14.1: chart redone on TradingView Lightweight Charts with series markers (prototype b-ticker-track-record-v2). Data: data/cramer_posts.json from Ticker Tracker
   ({generated_at, source, posts:[{id,url,ts_et,text,tk,s,joke,hype,likes,reposts,views,levels}]}).
   Moves are computed here from the dashboard's prices.json daily bars (v2.js passes them in); live bars are ignored.
   Cramer posts never mix into the other tabs.
   Inc 14.2: "Rest of day" (the rd measure, spec §2 changelog Nov 26 4:41 PM): from the open of the intraday bar the post landed in
   to that day's 4 PM ET close, precomputed by scripts/cramer_rod.py into data/cramer_rod.json (our file). If that file or a row is
   missing, posts outside market hours fall back to daily bars and in-session posts show "no intraday data".
   Inc 15 (spec (internal spec), approved Nov 26 10:58 PM ET; addendum 10:57 PM):
   - auto-refresh: while the tab is visible, re-fetch data/cramer_posts.json every 60 s (no-store + ?t=); when generated_at or
     the row count changes, redraw in place (same ticker, Inverse toggle, timeframe). Paused while document.hidden.
   - header "Last updated h:mm AM/PM ET" + amber "New Cramer post, h:mm AM/PM ET" pill for posts that arrive after the tab opened
     (clears on click or after 30 min).
   - 15m / 1h / D / W / M switch (same as v2.js TIMEFRAMES). 15m and 1h candles are built here from Ticker Tracker's 1-minute store
     1-minute bars (not in the public snapshot), bucketed in ET session time from 9:30; markers sit on the candle that contains the post. */
(() => {
  "use strict";
  const POSTS_URL = "data/cramer_posts.json";
  const ROD_URL = "data/cramer_rod.json";
  const MIN_DIR = null;  // public snapshot: no 1-minute store
  const POLL_MS = 60000, BADGE_MS = 30 * 60000;
  const TIMEFRAMES = ["D", "W", "M"];  // public snapshot: daily data only
  const INTRA = { "15m": 15, "1h": 60 };
  const NO_MIN_HINT = "Intraday data only for recently posted tickers";
  const NEW_UNTIL = "2026-12-10"; // "NEW" badge for 2 weeks from the Nov 26 build
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const root = () => document.getElementById("tab-cramer");
  const $ = (s, r) => (r || root()).querySelector(s);
  const $$ = (s, r) => [...(r || root()).querySelectorAll(s)];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fdate = (d) => d ? MON[+d.slice(5, 7) - 1] + " " + (+d.slice(8, 10)) : "—";
  const pct = (v) => v == null ? '<span class="pend">waiting</span>' : Math.abs(v) < 0.05 ? '<span class="muted">0.0%</span>' : `<span class="${v >= 0 ? "pos" : "neg"}">${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}%</span>`;
  const pctTxt = (v) => v == null ? "waiting" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(1)}%`;
  const knum = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + "k" : String(n);
  const MEAS = { rd: { short: "Rest of day", long: "from the price in the minute he posted to that day’s 4 PM close (posts made outside market hours use the next session, open to close)" }, r1: { short: "Next day", long: "by the close of the first trading day after his post" }, r5: { short: "1 week", long: "5 trading days (about a week) after his post" }, r20: { short: "1 month", long: "20 trading days (about a month) after his post" } };
  const tkLabel = (t) => t === "SPY" ? "Market" : t;
  function cat(p, inv) { if (p.joke || p.hype) return "joke"; const s = inv ? -p.s : p.s; return s > 0 ? "bull" : s < 0 ? "bear" : "mixed"; }
  const CATNAME = { bull: "Bullish", bear: "Bearish", mixed: "Mixed", joke: "Joke / hype" };
  const GLYPH = { bull: "▲", bear: "▼", mixed: "■", joke: "★" };
  function sentLabel(s) { return { 2: "Very bullish", 1: "Bullish", 0: "Mixed", "-1": "Bearish", "-2": "Very bearish" }[s]; }
  function sentHtml(s, prefix) { const c = s > 0 ? "bull" : s < 0 ? "bear" : "mixed"; return `<span class="sent ${c}">${prefix ? prefix + " " : ""}${GLYPH[c]} ${sentLabel(s)} (${s > 0 ? "+" : s < 0 ? "−" : ""}${Math.abs(s)})</span>`; }
  // did doing the opposite work? true / false / null (not counted) / "w" (waiting)
  const noRd = (p, key) => key === "rd" && p.rd_note === "no intraday data";
  function worked(p, key) { if (p.s === 0 || p.joke || p.hype || p.noprice || noRd(p, key)) return null; const v = p[key]; if (v == null) return "w"; return p.s > 0 ? v < 0 : v > 0; }
  function tallyWorked(list, key) { let y = 0, n = 0, w = 0; for (const p of list) { const r = worked(p, key); if (r === true) y++; else if (r === false) n++; else if (r === "w") w++; } return { y, n, w, t: y + n }; }
  function riseFall(list, key) { let r = 0, f = 0, fl = 0, w = 0; for (const p of list) { if (p.noprice || noRd(p, key)) continue; const v = p[key]; if (v == null) w++; else if (v > 0) r++; else if (v < 0) f++; else fl++; } return { r, f, fl, w }; }
  function seg(el, opts, val, on, cls, label) {
    el.className = "seg" + (cls ? " " + cls : ""); el.setAttribute("role", "group"); if (label) el.setAttribute("aria-label", label);
    el.innerHTML = opts.map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === val}">${l}</button>`).join("");
    el.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; $$("button", el).forEach((x) => x.setAttribute("aria-pressed", x === b)); on(b.dataset.v); };
  }

  /* ---------- data: validate the contract, compute moves from prices.json ---------- */
  const TK_RE = /^[A-Z0-9][A-Z0-9.\-^=]{0,11}$/;
  const TS_RE = /^(\d{4}-\d{2}-\d{2}) (\d{2}):(\d{2})$/;
  const int = (v) => Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0;
  function normPost(r) {
    if (!r || typeof r !== "object") return null;
    const id = String(r.id == null ? "" : r.id).trim(), tk = String(r.tk || "").trim().toUpperCase(), m = TS_RE.exec(String(r.ts_et || "").trim());
    const s = Number(r.s);
    if (!/^\d{1,25}$/.test(id) || !TK_RE.test(tk) || !m || !Number.isInteger(s) || s < -2 || s > 2) return null;
    const url = /^https:\/\/(x|twitter)\.com\//.test(String(r.url || "")) ? String(r.url) : `https://x.com/jimcramer/status/${id}`;
    const h = +m[2], mi = m[3];
    return {
      id: `${id}|${tk}`, xid: id, url, ts: `${m[1]} ${m[2]}:${mi}`, date: m[1], hm24: `${m[2]}:${mi}`,
      hm: `${h % 12 || 12}:${mi} ${h < 12 ? "AM" : "PM"}`, tk, s, joke: r.joke === true, hype: r.hype === true,
      text: String(r.text || ""), likes: int(r.likes), rt: int(r.reposts), views: int(r.views),
      lv: Array.isArray(r.levels) ? r.levels.map((x) => String(x)).filter(Boolean).slice(0, 8) : [],
    };
  }
  function barsFor(prices, tk) {
    const B = prices && prices.bars;
    if (!B) return null;
    const raw = B[tk] || B[tk.replace(/-/g, ".")] || B[tk.replace(/\./g, "-")];
    if (!Array.isArray(raw)) return null;
    const ok = raw.filter((b) => b && !b.live && /^\d{4}-\d{2}-\d{2}$/.test(b.date) && [b.open, b.high, b.low, b.close].every((x) => typeof x === "number" && Number.isFinite(x)));
    return ok.length ? ok : null;
  }
  // Base = open of the first session after the post (same day if posted before 9:30 AM ET on a trading day).
  // r1/r5/r20 = close of session 1/5/20 counted from the base session; since = latest close. Not there yet = null (waiting).
  function computeMoves(p, bars) {
    const out = { base_date: null, base: null, r1: null, r5: null, r20: null, since: null, noprice: !bars };
    if (!bars) return out;
    const i = bars.findIndex((b) => b.date > p.date || (b.date === p.date && p.hm24 < "09:30"));
    if (i < 0 || !(bars[i].open > 0)) return out;
    // post made before this ticker's price history starts: no fair base, treat as no price data
    if (i === 0 && (Date.parse(bars[0].date) - Date.parse(p.date)) / 864e5 > 4) { out.noprice = true; return out; }
    const base = bars[i].open, mv = (k) => (i + k - 1 < bars.length ? (bars[i + k - 1].close / base - 1) * 100 : null);
    return Object.assign(out, { base_date: bars[i].date, base, r1: mv(1), r5: mv(5), r20: mv(20), since: (bars[bars.length - 1].close / base - 1) * 100 });
  }
  // Rest of day without the precomputed row: outside market hours = open -> close of the session measured; in-session needs intraday bars.
  const RD_NULL = { rd: null, rd_note: null, session: null, rd_date: null, post_price: null, post_price_time: null, post_res: null, day_close: null };
  function rodFallback(p, bars) {
    const o = Object.assign({}, RD_NULL);
    if (!bars || p.noprice) { o.rd_note = "no price data"; return o; }
    const today = bars.find((b) => b.date === p.date), inSess = today && p.hm24 >= "09:30" && p.hm24 < "16:00";
    if (inSess) return Object.assign(o, { session: "from post", rd_date: p.date, rd_note: "no intraday data" });
    const b = today && p.hm24 < "09:30" ? today : bars.find((x) => x.date > p.date);
    o.session = today && p.hm24 < "09:30" ? "open to close" : "next session";
    if (!b) { o.rd_note = "waiting"; return o; }
    return Object.assign(o, { rd_date: b.date, post_price: b.open, post_price_time: "9:30 AM", post_res: "daily open", day_close: b.close, rd: (b.close / b.open - 1) * 100 });
  }
  function rodRow(r) {
    const num = (v) => typeof v === "number" && Number.isFinite(v) ? v : null, str = (v) => typeof v === "string" ? v : null;
    const o = { rd: num(r.rest_of_day_pct), rd_note: str(r.rest_of_day_note), session: str(r.session_label), rd_date: str(r.session_date),
      post_price: num(r.post_price), post_price_time: str(r.post_price_time), post_res: str(r.post_price_res), day_close: num(r.day_close) };
    if (o.rd != null && (o.post_price == null || o.day_close == null)) o.rd = null;
    if (o.rd == null && !o.rd_note) o.rd_note = "waiting";
    return o;
  }
  function build(raw, prices, rod) {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.posts)) return null;
    const posts = [], seen = new Set(), px = {}, barCache = {};
    let dropped = 0;
    raw.posts.forEach((r) => {
      const p = normPost(r);
      if (!p || seen.has(p.id)) { dropped++; return; }
      seen.add(p.id);
      if (!(p.tk in barCache)) barCache[p.tk] = barsFor(prices, p.tk);
      Object.assign(p, computeMoves(p, barCache[p.tk]));
      const rr = rod && rod[p.id];
      Object.assign(p, p.noprice ? Object.assign({}, RD_NULL, { rd_note: "no price data" }) : rr && typeof rr === "object" && rr.rest_of_day_note !== "no price data" ? rodRow(rr) : rodFallback(p, barCache[p.tk]));
      posts.push(p);
    });
    Object.entries(barCache).forEach(([tk, b]) => { if (b) px[tk] = b.map((x) => [x.date, x.open, x.high, x.low, x.close]); });
    const spy = barsFor(prices, "SPY");
    const latest = spy ? spy[spy.length - 1].date : Object.values(px).reduce((a, b) => (b[b.length - 1][0] > a ? b[b.length - 1][0] : a), "");
    const dates = posts.map((p) => p.date).sort();
    return { posts, px, latest: latest || null, first: dates[0] || null, last: dates[dates.length - 1] || null, dropped,
      generated_at: typeof raw.generated_at === "string" ? raw.generated_at : "", sample: raw.sample === true };
  }

  /* ---------- state ---------- */
  let IC = null, loadState = "idle", rawData = null, rodData = null, pricesRef, builtFor;
  const S = { tk: "NVDA", key: "r20", inv: false, tf: "D", range: "ytd", cats: { bull: true, bear: true, mixed: true, joke: true }, mo: "", q: "", sort: "new", sel: null, shown: 20, tq: "",
    view: "ticker", tall: false, scope: "all", tsort: { ticker: ["n", -1], conv: ["lvl", -1] } };
  let counts = {}, TICKERS = [];
  const pxOf = (t) => IC.px[t] || null;
  function rangeStart() {
    const L = IC.latest || IC.last || "2026-12-31";
    if (S.range === "ytd") return `${L.slice(0, 4)}-01-01`;
    const d = new Date(L + "T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() - (S.range === "3m" ? 3 : 6)); return d.toISOString().slice(0, 10);
  }
  const inRange = (p) => p.date >= rangeStart();
  const tkPosts = (t) => IC.posts.filter((p) => p.tk === t && inRange(p));
  function weekChg(t) { const b = pxOf(t); if (!b || b.length < 6) return null; return (b[b.length - 1][4] / b[b.length - 6][4] - 1) * 100; }
  const mshort = () => MEAS[S.key].short.toLowerCase();
  const mafter = () => S.key === "rd" ? "by that day’s close" : `${mshort()} after`;
  const mmove = () => S.key === "rd" ? "rest-of-day move" : `move ${mshort()}`;

  /* ---------- states ---------- */
  function stateBox(html) { root().innerHTML = `<div class="ic-state empty" role="status">${html}</div>`; }
  function skeleton() {
    root().innerHTML = `<div class="grid-b" aria-busy="true"><aside class="panel ic-list">${'<div class="skel" style="height:44px"></div>'.repeat(6)}</aside>
      <section class="panel center"><div class="skel" style="height:60px"></div><div class="skel" style="height:300px"></div></section>
      <aside class="panel postsp">${'<div class="skel" style="height:110px"></div>'.repeat(3)}</aside></div>`;
  }
  function load() {
    loadState = "loading";
    // our Rest of day file; missing or unreadable just means the daily-bar fallback
    const rod = fetch(ROD_URL, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => { rodData = j && j.rows && typeof j.rows === "object" ? j.rows : null; }).catch(() => { rodData = null; });
    return fetch(POSTS_URL, { cache: "no-store" }).then((r) => {
      if (r.status === 404) { loadState = "missing"; return null; }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    }).then((j) => { if (loadState === "missing") return; rawData = j; loadState = j && Array.isArray(j.posts) ? "ok" : "bad"; })
      .catch(() => { loadState = rawData ? "ok" : "missing"; })
      .then(() => rod)
      .then(() => loadMinIndex())
      .then(() => { if (rawData && Array.isArray(rawData.posts)) { seenIds = idSet(rawData); startPolling(); } })
      .then(() => { const tab = root(); if (tab && tab.classList.contains("active")) render({ prices: pricesRef }); });
  }

  /* ---------- page markup (prototype index.src.html, ids prefixed ic-) ---------- */
  function shell() {
    root().innerHTML = `
<div class="ic-hdr"><p class="ic-src" id="ic-src"></p><span class="ic-updated" id="ic-updated"></span><button type="button" class="ic-newpill" id="ic-newpill" hidden></button></div>
<div class="tmobile"><div id="ic-tchips" class="tchips" aria-label="Tickers he posts about most"></div><label class="lbl">All tickers <select id="ic-tselect" aria-label="Choose ticker"></select></label></div>
<div class="grid-b">
  <aside class="panel ic-list" aria-label="Tickers">
    <div class="ic-panel-head"><h2>Tickers he posts about</h2><p class="caption">Most posts first. Amber bar = how often doing the <b>opposite</b> of his post worked (<span class="mlbl">1 month after</span>).</p>
      <input type="search" id="ic-tsearch" placeholder="Find ticker…" aria-label="Find ticker"></div>
    <div id="ic-tlist" class="ic-tlist"></div>
  </aside>
  <section class="panel center" aria-label="Ticker chart">
    <div id="ic-focus"></div>
    <div class="ctls">
      <div class="ctl"><span class="lbl">Measure after</span><div id="ic-c-meas"></div></div>
      <div class="ctl"><span class="lbl">Show</span><div id="ic-c-inv"></div></div>
      <div class="ctl"><span class="lbl">Range</span><div id="ic-c-range"></div></div>
    </div>
    <div class="chiprow"><span class="lbl">His posts on the chart (click to show or hide). Counts: did <span class="tkname"></span> rise or fall <span class="mlbl">1 month after</span>?</span><div class="chips" id="ic-chips" role="group" aria-label="Show or hide post types"></div></div>
    <p class="tally" id="ic-tally"></p>
    <div class="ic-tfrow"><div class="tf-switch" id="ic-tf" role="group" aria-label="Chart timeframe">${TIMEFRAMES.map((t) => `<button type="button" data-tf="${t}" aria-pressed="${t === S.tf}">${t}</button>`).join("")}</div><span class="ic-tfnote" id="ic-tfnote"></span></div>
    <div class="layers" id="ic-layers" role="group" aria-label="Chart lines"></div>
    <div class="chartbox" id="ic-chartbox"><div class="lwc" id="ic-pxchart" aria-label="Price chart with Cramer posts"></div></div>
    <p class="howto" id="ic-legend"></p>
  </section>
  <aside class="panel postsp" aria-label="His posts">
    <div class="phead"><h2 id="ic-p-title">Posts</h2><p class="caption">What he wrote, his take, the opposite, and how the stock moved after. Hover a card to find it on the chart.</p></div>
    <div class="finder"><select id="ic-f-mo" aria-label="Month"></select><select id="ic-f-sort" aria-label="Sort"><option value="new">Newest first</option><option value="old">Oldest first</option><option value="big">Biggest move</option><option value="liked">Most liked</option></select><input type="search" id="ic-f-q" placeholder="Search what he said…" aria-label="Search posts"></div>
    <p class="found" id="ic-found" aria-live="polite"></p>
    <div class="pscroll" id="ic-pscroll"><div class="cards" id="ic-cards"></div><button type="button" class="btn more" id="ic-more" hidden>Show more</button></div>
  </aside>
</div>
<section class="panel trk" aria-label="Track record">
  <div class="trk-head"><div><h2>Cramer’s track record</h2><p class="caption" id="ic-trk-cap"></p></div>
    <div class="ctls"><div id="ic-t-view"></div><div id="ic-t-scope"></div></div></div>
  <div class="tscroll"><table class="ttable" id="ic-ttable"></table></div>
</section>
<p class="ic-foot">Source: @jimcramer posts on X, scored by Ticker Tracker. Moves use daily prices from the dashboard’s prices.json, measured from the next market open after each post; Rest of day runs from the open of the intraday bar he posted in (1-minute when Yahoo still has it, otherwise 5-minute, 15-minute or hourly) to that day’s 4 PM close. “Market” posts are measured with SPY. Not financial advice.</p>`;
  }

  /* ---------- tooltip / cards / chart (prototype ic.js) ---------- */
  function tipHtml(p, inv) {
    const c = cat(p, inv);
    return `<div class="th"><b>${fdate(p.date)} · ${p.hm} ET</b><span class="tkpill">${esc(tkLabel(p.tk))}</span>${sentHtml(p.s, "Cramer:")}${inv ? `<span class="invtag">Inverse view: ${CATNAME[c]}</span>` : ""}${p.joke ? '<span class="g joke">★ joke</span>' : p.hype ? '<span class="g joke">★ hype</span>' : ""}</div>
  <div class="tt">“${esc(p.text.length > 260 ? p.text.slice(0, 257) + "…" : p.text)}”</div>
  <div class="tm">${p.noprice ? "No price data for this ticker" : `${p.tk === "SPY" ? "SPY" : esc(p.tk)} after: rest of day ${p.rd_note === "no intraday data" ? "no intraday data" : pctTxt(p.rd)}${p.session && p.session !== "from post" ? ` (${p.session})` : ""} · next day ${pctTxt(p.r1)} · 1 week ${pctTxt(p.r5)} · 1 month ${pctTxt(p.r20)}`} · ♥ ${knum(p.likes)}</div>`;
  }
  function showTip(box, evt, html) {
    let t = $(".tip", box); if (!t) { t = document.createElement("div"); t.className = "tip"; t.setAttribute("role", "tooltip"); box.appendChild(t); }
    t.innerHTML = html; t.hidden = false;
    const r = box.getBoundingClientRect(), w = t.offsetWidth, h = t.offsetHeight;
    let x = evt.clientX - r.left + 14, y = evt.clientY - r.top + 14;
    if (x + w > r.width) x = Math.max(0, evt.clientX - r.left - w - 14);
    if (y + h > r.height + 60) y = Math.max(-40, evt.clientY - r.top - h - 14);
    t.style.left = x + "px"; t.style.top = y + "px";
  }
  function hideTip(box) { const t = $(".tip", box); if (t) t.hidden = true; }
  function invTag(p) { if (p.joke || p.hype) return '<span class="invtag" title="Jokes and promo posts are left out of the inverse math">Inverse: skipped (joke / hype)</span>'; const c = p.s > 0 ? "bear" : p.s < 0 ? "bull" : "mixed"; return `<span class="invtag" title="The inverse is simply the opposite of his take">Inverse: ${GLYPH[c]} ${c === "mixed" ? "no clear side" : CATNAME[c]}</span>`; }
  const money = (v) => "$" + v.toFixed(2);
  function rdCell(p) {
    const sub = p.session === "from post" ? "to 4 PM close" : p.session === "open to close" ? "open to close" : p.session === "next session" ? "next session" : "";
    return `<div class="rdc" title="${sub}"><span class="l">Rest of day</span><span class="v">${p.rd_note === "no intraday data" ? '<span class="pend">no intraday data</span>' : pct(p.rd)}</span></div>`;
  }
  function rdLine(p) {
    if (p.rd_note === "no intraday data") return `<div class="rdl"><b>Rest of day:</b> <span class="pend">no intraday data</span> for ${fdate(p.date)} (the free source has a gap that day).</div>`;
    if (p.rd == null) return `<div class="rdl"><b>Rest of day:</b> <span class="pend">waiting</span> for ${p.session === "from post" || p.session === "open to close" ? "that day" : "the next session"} to close.</div>`;
    if (p.session === "from post") return `<div class="rdl"><b>Rest of day:</b> ${esc(p.tk)} <b>${money(p.post_price)}</b> at ${esc(p.post_price_time || "")} → close ${money(p.day_close)}, ${pct(p.rd)} <span class="muted">(${esc(p.post_res || "intraday")} bar he posted in)</span></div>`;
    const why = p.session === "open to close" ? "Posted before the open" : "Posted after the close";
    return `<div class="rdl"><b>Rest of day:</b> ${why}, so ${p.session === "next session" ? `next session (${fdate(p.rd_date)})` : "that day"}: open <b>${money(p.post_price)}</b> → close ${money(p.day_close)}, ${pct(p.rd)}</div>`;
  }
  function cardHtml(p, inv, key) {
    const w = worked(p, key || "r20");
    const wk = w === null ? "" : w === "w" ? '<span class="worked w">inverse: waiting</span>' : w ? '<span class="worked y">Inverse worked</span>' : '<span class="worked n">He was right</span>';
    const t = esc(p.tk);
    return `<article class="card" data-id="${esc(p.id)}" tabindex="0">
  <div class="ch"><span class="d">${fdate(p.date)}, ${p.hm} ET</span><span class="tkpill" data-tk="${t}" title="${p.tk === "SPY" ? "About the overall market; measured with SPY" : "Show " + t}">${esc(tkLabel(p.tk))}</span>${p.joke ? '<span class="g joke" style="width:auto">★ joke</span>' : p.hype ? '<span class="g joke" style="width:auto">★ hype</span>' : ""}<span style="margin-left:auto">${wk}</span></div>
  <div class="txt">“${esc(p.text)}”</div>
  <div class="ss">${sentHtml(p.s, "Cramer:")}${invTag(p)}${p.lv.length ? `<span class="lbl">Prices he mentioned</span>${p.lv.map((v) => `<span class="lv">${esc(v)}</span>`).join("")}` : ""}</div>
  ${p.noprice ? '<div class="moves"><div style="grid-column:1/-1" class="pend">No daily prices for this ticker in the dashboard yet</div></div>' :
    `${rdLine(p)}<div class="moves m5" title="${t}: Next day, 1 week and 1 month are measured from the next market open after the post">${rdCell(p)}<div><span class="l">Next day</span><span class="v">${pct(p.r1)}</span></div><div><span class="l">1 week</span><span class="v">${pct(p.r5)}</span></div><div><span class="l">1 month</span><span class="v">${pct(p.r20)}</span></div><div><span class="l">Since, to ${fdate(IC.latest)}</span><span class="v">${pct(p.since)}</span></div></div>`}
  <div class="cf"><span>♥ ${knum(p.likes)} · ↻ ${knum(p.rt)} · ${knum(p.views)} views</span><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Open on X ↗</a></div></article>`;
  }
  /* Inc 14.1: TradingView Lightweight Charts v5.3.0 (vendor/lightweight-charts, already loaded by index.html),
     same createChart setup as the Ticker Timeline's ensureChart()/attachSeries() in v2.js, per spec §4-§6 and
     prototype b-ticker-track-record-v2. Exceptions from the spec: fontSize 12 and the library's own crosshair labels. */
  const CFG = window.DASHBOARD_CONFIG || {};
  const CANDLE = Object.assign({ upBody: "rgba(76,175,80,0.5)", downBody: "rgba(255,255,255,0.5)", upBorder: "#4CAF50", downBorder: "#FFFFFF", upWick: "#4CAF50", downWick: "#FFFFFF" }, CFG.candles || {});
  const SC = CFG.sentiment || {};
  // Inc 14.3 ("Make bearish markers red"): bearish is red on this tab only; config.js (white, shared with the candles and other tabs) is left alone
  const MCOL = { bull: SC.bullish || "#4CAF50", bear: "#f06470", mixed: SC.mixed || "#e0b34c", joke: "#b07cff" };
  const fade = (c) => /^#fff(fff)?$/i.test(c) ? "rgba(255,255,255,0.22)" : c + "38";
  const LW = { chart: null, candles: null, s20: null, s50: null, mk: null, tk: null, range: null, vis: [], byId: new Map(), hover: null, layers: { candles: true, s20: true, s50: true } };
  function sma(b, n) { const out = []; let sum = 0; for (let i = 0; i < b.length; i++) { sum += b[i][4]; if (i >= n) sum -= b[i - n][4]; if (i >= n - 1) out.push({ time: b[i][0], value: sum / n }); } return out; }
  const fdateY = (d) => fdate(d) + ", " + d.slice(0, 4);
  const tStr = (t) => typeof t === "string" ? t : t && t.year ? `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}` : "";
  function dropChart() { if (LW.chart) { try { LW.chart.remove(); } catch (e) {} } Object.assign(LW, { chart: null, candles: null, s20: null, s50: null, mk: null, tk: null, range: null, vis: [], byId: new Map(), hover: null }); }
  function ensureChart() {
    const el = $("#ic-pxchart");
    if (LW.chart && LW.el === el) return true;
    dropChart();
    if (!el || typeof LightweightCharts === "undefined") return false;
    const L = LightweightCharts; LW.el = el;
    LW.chart = L.createChart(el, {
      autoSize: true,
      layout: { background: { type: "solid", color: "transparent" }, textColor: "#8b95a8", fontSize: 12, attributionLogo: true,
        fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
      grid: { vertLines: { visible: false }, horzLines: { color: "rgba(255,255,255,0.045)" } },
      rightPriceScale: { borderColor: "#232a37", scaleMargins: { top: 0.12, bottom: 0.12 }, autoScale: true },
      timeScale: { borderColor: "#232a37", rightOffset: 6, fixLeftEdge: false, fixRightEdge: false },
      crosshair: { horzLine: { color: "#3a4356", labelBackgroundColor: "#232a37" }, vertLine: { color: "#3a4356", labelBackgroundColor: "#232a37" } },
      localization: { timeFormatter: (t) => { if (typeof t === "number") { const e = etp(t); return `${fdate(e.date)}, ${hm12(e.mins)} ET`; } const d = tStr(t); return d ? (S.tf === "W" ? "Week of " : "") + fdateY(d) : ""; } },
    });
    LW.chart.timeScale().applyOptions({ tickMarkFormatter: (t, type) => {
      if (typeof t === "number") { const e = etp(t); return type <= 1 ? MON[+e.date.slice(5, 7) - 1] : type === 2 ? fdate(e.date) : hm12(e.mins).replace(/ (AM|PM)$/, ""); }
      const d = tStr(t); if (!d) return null; return type <= 1 ? MON[+d.slice(5, 7) - 1] : type === 2 ? fdate(d) : null; } });
    const common = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
    LW.s50 = LW.chart.addSeries(L.LineSeries, { ...common, color: "#b07cff", lineWidth: 2, visible: LW.layers.s50 });
    LW.s20 = LW.chart.addSeries(L.LineSeries, { ...common, color: "#4ea1ff", lineWidth: 2, visible: LW.layers.s20 });
    LW.candles = LW.chart.addSeries(L.CandlestickSeries, { upColor: CANDLE.upBody, downColor: CANDLE.downBody, borderUpColor: CANDLE.upBorder, borderDownColor: CANDLE.downBorder,
      wickUpColor: CANDLE.upWick, wickDownColor: CANDLE.downWick, priceLineVisible: false, lastValueVisible: true, visible: LW.layers.candles });
    LW.mk = L.createSeriesMarkers(LW.candles, []);
    const box = $("#ic-chartbox");
    LW.chart.subscribeCrosshairMove((param) => {
      const id = param && param.hoveredObjectId != null ? String(param.hoveredObjectId) : null, p = id && LW.byId.get(id);
      if (!p || !param.point) { if (LW.hover) { LW.hover = null; hideTip(box); hl(S.sel ? [S.sel] : []); box.style.cursor = ""; } return; }
      const r = box.getBoundingClientRect();
      showTip(box, { clientX: r.left + param.point.x, clientY: r.top + param.point.y }, tipHtml(p, S.inv)); box.style.cursor = "pointer";
      if (LW.hover !== id) { LW.hover = id; hl([id]); }
    });
    LW.chart.subscribeClick((param) => { const id = param && param.hoveredObjectId != null ? String(param.hoveredObjectId) : null; if (id && LW.byId.has(id)) select(id); });
    $("#ic-layers").innerHTML = [["candles", "linear-gradient(90deg,#4CAF50 50%,#fff 50%)"], ["s20", "#4ea1ff"], ["s50", "#b07cff"]]
      .map(([k, c]) => `<button type="button" class="lay" data-k="${k}" aria-pressed="${LW.layers[k]}"><i style="background:${c}"></i><span>${layerLabel(k)}</span></button>`).join("");
    $$("#ic-layers .lay").forEach((b) => b.onclick = () => { const k = b.dataset.k; LW.layers[k] = !LW.layers[k]; b.setAttribute("aria-pressed", LW.layers[k]); LW[k].applyOptions({ visible: LW.layers[k] }); });
    return true;
  }
  function markerFor(p, focus) {
    const c = cat(p, S.inv), foc = focus && focus.length, on = !foc || focus.includes(p.id), col = on ? MCOL[c] : fade(MCOL[c]);
    const m = { time: p._t, id: p.id, color: col, size: foc && focus.includes(p.id) ? 2 : 1,
      position: c === "bull" ? "belowBar" : "aboveBar", shape: c === "bull" ? "arrowUp" : c === "bear" ? "arrowDown" : c === "mixed" ? "square" : "circle" };
    if (c === "joke") m.text = "★";
    return m;
  }
  function hl(ids) { if (LW.mk) LW.mk.setMarkers(LW.vis.map((p) => markerFor(p, ids))); }

  /* ---------- page (prototype app.js) ---------- */
  function renderList() {
    const q = S.tq.trim().toUpperCase(), list = TICKERS.filter((t) => !q || t.includes(q) || (t === "SPY" && "MARKET".includes(q)));
    $("#ic-tlist").innerHTML = list.length ? list.map((t) => { const ps = tkPosts(t), w = tallyWorked(ps, S.key), c = weekChg(t);
      return `<button type="button" class="ic-trow ${t === S.tk ? "on" : ""}" data-tk="${esc(t)}"><span><span class="tsym">${esc(tkLabel(t))}</span>${t === "SPY" ? ' <span class="tmeta">(SPY)</span>' : ""}<br><span class="tmeta">${ps.length} post${ps.length === 1 ? "" : "s"}</span></span><span class="tchg">${c == null ? '<span class="muted">no prices</span>' : pct(c)}<br><span class="tmeta">last week</span></span>
    <span class="ibar"><i style="width:${w.t ? w.y / w.t * 100 : 0}%"></i></span><span class="icap">${w.t ? `Inverse worked <b>${w.y} of ${w.t}</b>` : '<span class="muted">Nothing to score yet</span>'}${w.w ? ` <span class="muted">· ${w.w} waiting</span>` : ""}</span></button>`; }).join("")
      : `<p class="empty">No ticker matches “${esc(S.tq)}”.</p>`;
    $$("#ic-tlist .ic-trow").forEach((b) => b.onclick = () => pick(b.dataset.tk));
    $("#ic-tchips").innerHTML = TICKERS.slice(0, 12).map((t) => `<button type="button" data-tk="${esc(t)}" class="${t === S.tk ? "on" : ""}">${esc(tkLabel(t))} <span class="muted">${counts[t]}</span></button>`).join("");
    $$("#ic-tchips button").forEach((b) => b.onclick = () => pick(b.dataset.tk));
    $("#ic-tselect").value = S.tk;
  }
  function pick(t) { S.tk = t; S.sel = null; S.mo = ""; S.q = ""; $("#ic-f-mo").value = ""; $("#ic-f-q").value = ""; S.shown = 20; S.cats = { bull: true, bear: true, mixed: true, joke: true }; renderAll(); }
  function filtered() { const q = S.q.trim().toLowerCase(); return tkPosts(S.tk).filter((p) => S.cats[cat(p, S.inv)] && (!S.mo || p.date.startsWith(S.mo)) && (!q || p.text.toLowerCase().includes(q))); }
  function avg(a) { const b = a.filter((v) => v != null); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : null; }
  const scorable = (p) => !p.joke && !p.hype && !p.noprice;
  // same-day banner: always Rest of day, whatever Measure after is set to
  function sameDay(ps, nm) {
    const rw = tallyWorked(ps, "rd"), rn = ps.filter((p) => !p.noprice && p.rd_note === "no intraday data").length;
    return `<div class="ic-sameday" title="From the price in the minute he posted to the 4 PM close. Posts outside market hours: next session, open to close."><b>Same day:</b> after his posts, ${nm} closed the day <b>against his take ${rw.y} of ${rw.t}</b> times${rw.w ? ` · ${rw.w} waiting` : ""}${rn ? ` · ${rn} with no intraday data` : ""}. <span class="muted">Measured from the minute he posted to the 4 PM close.</span></div>`;
  }
  function renderFocus() {
    const t = S.tk, ps = tkPosts(t), b = pxOf(t), w = tallyWorked(ps, S.key), bu = ps.filter((p) => p.s > 0 && scorable(p)), be = ps.filter((p) => p.s < 0 && scorable(p));
    const wb = tallyWorked(bu, S.key), wr = tallyWorked(be, S.key), nm = esc(t === "SPY" ? "SPY" : t), last = ps.length ? ps.reduce((a, p) => (p.ts > a.ts ? p : a)) : null;
    const ab = avg(bu.map((p) => p[S.key])), ar = avg(be.map((p) => p[S.key]));
    const px = b ? b[b.length - 1][4] : null, wc = weekChg(t), lastD = b ? b[b.length - 1][0] : null;
    $$(".tkname").forEach((e) => e.textContent = t === "SPY" ? "SPY" : t); $$(".mlbl").forEach((e) => e.textContent = mafter());
    const xy = (x) => `${x.y} <small>of ${x.t}</small>`;
    $("#ic-focus").innerHTML = `<div class="ic-focus-head"><span class="sym">${t === "SPY" ? "Market posts" : nm}</span>${t === "SPY" ? '<span class="muted">measured with SPY</span>' : ""}${px != null ? `<span class="px">$${px.toFixed(2)}</span><span>${pct(wc)} this week</span><span class="muted">last close ${fdate(lastD)}</span>` : '<span class="muted">No daily prices in the dashboard for this ticker yet</span>'}</div>
  ${sameDay(ps, nm)}
  <div class="ic-fstats">
    <div class="ic-fstat hot"><div class="v">${xy(w)}${w.t ? ` <small class="muted">(${Math.round(w.y / w.t * 100)}%)</small>` : ""}</div><div class="l">times doing the <b>opposite</b> of his post worked (${mafter()})</div></div>
    <div class="ic-fstat"><div class="v">${xy(wb)}</div><div class="l">bullish posts where ${nm} then <b>fell</b></div></div>
    <div class="ic-fstat"><div class="v">${xy(wr)}</div><div class="l">bearish posts where ${nm} then <b>rose</b></div></div>
    <div class="ic-fstat"><div class="v">${ab == null ? '<span class="pend">waiting</span>' : pct(ab)}</div><div class="l">average ${mmove()} after a bullish post</div></div>
    <div class="ic-fstat"><div class="v">${!be.length ? '<span class="muted">none</span>' : ar == null ? '<span class="pend">waiting</span>' : pct(ar)}</div><div class="l">average ${mmove()} after a bearish post</div></div>
    <div class="ic-fstat"><div class="v">${ps.length}</div><div class="l">posts in this range${last ? ` · latest ${fdate(last.date)}` : ""}${w.w ? ` · ${w.w} waiting for prices` : ""}</div></div>
  </div>`;
  }
  function renderChips() {
    const ps = tkPosts(S.tk);
    $("#ic-chips").innerHTML = ["bull", "bear", "mixed", "joke"].map((c) => { const l = ps.filter((p) => cat(p, S.inv) === c), rf = riseFall(l, S.key);
      return `<button type="button" class="schip ${c}" data-c="${c}" aria-pressed="${S.cats[c]}"><span class="t1"><span class="g ${c}">${GLYPH[c]}</span><span class="nm">${CATNAME[c]}</span> <b>${l.length}</b></span><span class="t2">↑ rose ${rf.r} · ↓ fell ${rf.f}${rf.fl ? ` · → flat ${rf.fl}` : ""}${rf.w ? ` · ${rf.w} waiting` : ""}</span></button>`; }).join("");
    $$("#ic-chips .schip").forEach((b) => b.onclick = () => { S.cats[b.dataset.c] = !S.cats[b.dataset.c]; S.shown = 20; renderChips(); renderChart(); renderCards(); });
    const vis = filtered(), w = tallyWorked(vis, S.key);
    $("#ic-tally").innerHTML = vis.length ? `Showing ${vis.length} post${vis.length === 1 ? "" : "s"} on the chart: doing the opposite worked <b>${w.y} of ${w.t}</b> times ${mafter()}${w.w ? `, ${w.w} still waiting` : ""}.${S.inv ? ' <span class="invtag">Inverse view: each marker shows the opposite of what he said</span>' : ""}` : "";
  }
  function renderChart() {
    const daily = pxOf(S.tk), box = $("#ic-chartbox");
    if (!box) return;
    $$(".empty", box).forEach((e) => e.remove());
    renderTf();
    if (!ensureChart()) { box.insertAdjacentHTML("beforeend", '<div class="empty full"><b>Chart library didn’t load.</b> The posts are still listed.</div>'); renderLegend(); return; }
    const clear = () => { LW.candles.setData([]); LW.s20.setData([]); LW.s50.setData([]); LW.vis = []; LW.bars = []; LW.byId = new Map(); LW.tk = null; LW.range = null; hl([]); };
    if (!daily) {
      clear();
      box.insertAdjacentHTML("beforeend", `<div class="empty full"><b>No price chart for ${esc(S.tk)}.</b><br>The dashboard doesn’t have daily prices for this ticker yet, so moves show as “no price data”. The posts are still listed.</div>`);
      renderLegend(); return;
    }
    const intra = !!INTRA[S.tf];
    let m = null;
    if (intra) {
      m = minRec(S.tk);
      if (!m || m.status === "loading") { clear(); box.insertAdjacentHTML("beforeend", `<div class="empty full">Loading ${S.tf} candles for ${esc(S.tk)}…</div>`); if (!m) loadMin(S.tk); renderLegend(); return; }
      if (m.status !== "ok" || !m.bars1m.length) { clear(); box.insertAdjacentHTML("beforeend", `<div class="empty full"><b>No ${S.tf} candles for ${esc(S.tk)}.</b><br>The minute data couldn’t be read. Daily, weekly and monthly still work.</div>`); renderLegend(); return; }
    }
    const b = intra ? intraBars(m, INTRA[S.tf]) : S.tf === "W" ? aggBars(daily, weekKey) : S.tf === "M" ? aggBars(daily, (d) => d.slice(0, 8) + "01") : daily;
    const key = S.tk + "|" + S.tf;
    if (LW.tk !== key) {
      LW.candles.setData(b.map((x) => ({ time: x[0], open: x[1], high: x[2], low: x[3], close: x[4] })));
      LW.s20.setData(sma(b, 20)); LW.s50.setData(sma(b, 50)); LW.tk = key; LW.range = null; LW.bars = b;
      LW.chart.applyOptions({ timeScale: { timeVisible: intra, secondsVisible: false } });
      $$("#ic-layers .lay span").forEach((e) => e.textContent = layerLabel(e.parentNode.dataset.k));
    }
    // daily snap (unchanged since Inc 14): the post's base session; past the last bar -> last bar
    const days = daily.map((x) => x[0]), lastD = days[days.length - 1], daySet = new Set(days);
    const dSnap = (p) => p.base_date && daySet.has(p.base_date) ? p.base_date : (p.base_date || p.date) > lastD ? lastD : (days.find((x) => x >= p.date) || lastD);
    const snap = intra ? (p) => intraSnap(m, INTRA[S.tf], p) : S.tf === "W" ? (p) => weekKey(dSnap(p)) : S.tf === "M" ? (p) => dSnap(p).slice(0, 8) + "01" : dSnap;
    LW.vis = filtered().map((p) => { p._t = snap(p); return p; }).filter((p) => p._t != null)
      .sort((x, y) => (x._t < y._t ? -1 : x._t > y._t ? 1 : x.ts.localeCompare(y.ts)));
    LW.byId = new Map(LW.vis.map((p) => [p.id, p]));
    hl(S.sel ? [S.sel] : []);
    if (LW.range !== S.range + "|" + key) {
      LW.range = S.range + "|" + key;
      let i0;
      if (intra) { const ds = m.dates, keep = S.tf === "15m" ? 5 : 10, d0 = ds[Math.max(0, ds.length - keep)]; i0 = b.findIndex((x) => etp(x[0]).date >= d0); }
      else { const from = rangeStart(); i0 = b.findIndex((x) => x[0] >= from); }
      if (i0 < 0) i0 = 0;
      LW.chart.timeScale().setVisibleLogicalRange({ from: i0 - 4, to: b.length - 1 + 6 }); // +6 = empty space right of the last candle
    }
    if (!LW.vis.length) box.insertAdjacentHTML("beforeend", `<div class="empty">${!Object.values(S.cats).some(Boolean) ? "<b>All post types are hidden.</b> Turn a chip back on." : intra ? `<b>No posts in the ${S.tf} history.</b> Intraday history starts ${fdate(MIN.first)}.` : "<b>No posts in this range.</b> Try “This year”."}</div>`);
    renderLegend();
  }
  /* ---------- Inc 15: timeframes ---------- */
  const ETF = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const etCache = new Map();
  function etp(sec) { // epoch seconds -> {date:"YYYY-MM-DD", mins: minutes after midnight} in New York time
    let r = etCache.get(sec); if (r) return r;
    const o = {}; ETF.formatToParts(new Date(sec * 1000)).forEach((x) => { o[x.type] = x.value; });
    r = { date: `${o.year}-${o.month}-${o.day}`, mins: (+o.hour % 24) * 60 + +o.minute }; if (etCache.size > 200000) etCache.clear(); etCache.set(sec, r); return r;
  }
  const hm12 = (mins) => { const h = Math.floor(mins / 60), mi = String(mins % 60).padStart(2, "0"); return `${h % 12 || 12}:${mi} ${h < 12 ? "AM" : "PM"}`; };
  function weekKey(d) { const t = new Date(d + "T12:00:00Z"), wd = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - wd); return t.toISOString().slice(0, 10); }
  function aggBars(daily, keyFn) {
    const out = []; let cur = null;
    daily.forEach((x) => { const k = keyFn(x[0]); if (!cur || cur[0] !== k) { cur = [k, x[1], x[2], x[3], x[4]]; out.push(cur); } else { cur[2] = Math.max(cur[2], x[2]); cur[3] = Math.min(cur[3], x[3]); cur[4] = x[4]; } });
    return out;
  }
  const layerLabel = (k) => k === "candles" ? ({ "15m": "15-minute price", "1h": "Hourly price", D: "Daily price", W: "Weekly price", M: "Monthly price" })[S.tf]
    : `${k === "s20" ? 20 : 50}-${S.tf === "D" ? "day" : S.tf === "W" ? "week" : S.tf === "M" ? "month" : "candle"} average`;
  const MIN = { tickers: null, first: null, cache: {} };
  function loadMinIndex() {
    return Promise.resolve(null).then((j) => {
      const list = j && Array.isArray(j.tickers) ? j.tickers.filter((x) => x && x.ticker && (x.bars == null || x.bars > 0)) : [];
      MIN.tickers = new Set(list.map((x) => String(x.ticker).toUpperCase()));
      MIN.first = list.map((x) => x.first).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d || "")).sort()[0] || "2026-10-28";
    }).catch(() => { MIN.tickers = new Set(); MIN.first = "2026-10-28"; });
  }
  const minName = (t) => !MIN.tickers ? null : [t, t.replace(/-/g, "."), t.replace(/\./g, "-")].find((x) => MIN.tickers.has(x)) || null;
  const hasMin = (t) => !!minName(t);
  const minRec = (t) => MIN.cache[t] || null;
  function loadMin(t) {
    const name = minName(t); if (!name) return;
    MIN.cache[t] = { status: "loading" };
    Promise.reject(new Error("no 1-minute data in public snapshot")).then((j) => {
      MIN.cache[t] = prepMin(j);
    }).catch(() => { MIN.cache[t] = { status: "err", bars1m: [] }; }).then(() => { if (S.tk === t && INTRA[S.tf] && $("#ic-chartbox")) renderChart(); });
  }
  // 1m bars, regular session only (9:30 AM to 4 PM ET, bar start), sorted; per session date the 9:30 AM epoch
  function prepMin(j) {
    const rows = j && Array.isArray(j.bars) ? j.bars : [], bars = [], opens = {};
    rows.forEach((r) => { if (!Array.isArray(r) || r.length < 5 || !r.slice(0, 5).every((v) => typeof v === "number" && Number.isFinite(v))) return;
      const e = etp(r[0]), mins = e.mins - 570; if (mins < 0 || mins >= 390) return; bars.push(r); if (opens[e.date] == null) opens[e.date] = r[0] - mins * 60; });
    bars.sort((a, b) => a[0] - b[0]);
    return { status: "ok", bars1m: bars, opens, dates: Object.keys(opens).sort(), built: {} };
  }
  // 15m / 1h candles in ET session time: buckets start at 9:30 AM (1h: 9:30, 10:30 ... 3:30 PM, the last one 30 min)
  function intraBars(m, size) {
    if (m.built[size]) return m.built[size].bars;
    const out = [], byDate = {}; let cur = null;
    m.bars1m.forEach((r) => { const e = etp(r[0]), open = m.opens[e.date], st = open + Math.floor((e.mins - 570) / size) * size * 60;
      if (!cur || cur[0] !== st) { cur = [st, r[1], r[2], r[3], r[4]]; out.push(cur); (byDate[e.date] = byDate[e.date] || []).push(st); }
      else { cur[2] = Math.max(cur[2], r[2]); cur[3] = Math.min(cur[3], r[3]); cur[4] = r[4]; } });
    m.built[size] = { bars: out, byDate };
    return out;
  }
  // the candle that contains the post; before 9:30 AM -> that session's first candle; after 4 PM, weekend or holiday -> the next
  // session's first candle; before the minute history -> not drawn; after the last candle -> the last candle
  function intraSnap(m, size, p) {
    const bd = m.built[size].byDate, ds = m.dates; if (!ds.length) return null;
    const mins = +p.hm24.slice(0, 2) * 60 + +p.hm24.slice(3) - 570;
    if (bd[p.date] && mins < 390) {
      if (mins < 0) return bd[p.date][0];
      const t = m.opens[p.date] + Math.floor(mins / size) * size * 60, c = bd[p.date]; let pick = c[0];
      for (const x of c) { if (x <= t) pick = x; else break; }
      return pick;
    }
    if (p.date < ds[0]) return null;
    const nx = ds.find((d) => d > p.date);
    if (nx) return bd[nx] ? bd[nx][0] : null;
    const all = m.built[size].bars; return all.length ? all[all.length - 1][0] : null;
  }
  function renderTf() {
    const sw = $("#ic-tf"); if (!sw) return;
    const ok = hasMin(S.tk);
    if (INTRA[S.tf] && !ok) S.tf = "D"; // no minute data for this ticker: back to daily
    $$("button", sw).forEach((b) => { const dis = !!INTRA[b.dataset.tf] && !ok; b.disabled = dis; b.title = dis ? NO_MIN_HINT : ""; b.setAttribute("aria-pressed", b.dataset.tf === S.tf); });
    sw.onclick = (e) => { const b = e.target.closest("button"); if (!b || b.disabled || b.dataset.tf === S.tf) return; S.tf = b.dataset.tf; renderChart(); };
    $("#ic-tfnote").innerHTML = "";  // public snapshot: daily only
  }

  /* ---------- Inc 15: auto-refresh + header ---------- */
  let seenIds = null, newPost = null, badgeTimer = null;
  const poll = { timer: null, last: 0, busy: false, n: 0, changed: 0 };
  const idSet = (raw) => new Set((raw.posts || []).map((r) => { const p = normPost(r); return p && p.id; }).filter(Boolean));
  const tabShown = () => { const t = root(); return !!(t && t.classList.contains("active")) && !document.hidden; };
  const ETT = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
  function renderHeader() {
    if (!IC || !$("#ic-src")) return;
    $("#ic-src").innerHTML = `${IC.sample ? `<span class="sample">Sample: ${IC.posts.length} posts, test data</span> ` : ""}@jimcramer on X · ${IC.posts.length} scored post rows, ${fdate(IC.first)} – ${fdate(IC.last)} · prices through ${fdate(IC.latest)}`;
    const g = IC.generated_at ? new Date(IC.generated_at) : null, u = $("#ic-updated");
    if (g && !isNaN(g)) { u.textContent = `Last updated ${ETT.format(g)} ET`; u.title = `Cramer data written ${g.toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })} ET · checks for new posts every minute while this tab is open`; }
    else { u.textContent = ""; u.title = ""; }
    const pill = $("#ic-newpill");
    if (newPost && Date.now() - newPost.at >= BADGE_MS) newPost = null;
    pill.hidden = !newPost;
    if (newPost) { pill.textContent = `New Cramer post, ${newPost.hm} ET`; pill.title = `${newPost.tk === "SPY" ? "Market" : newPost.tk} · click to open it`; }
    pill.onclick = () => { const np = newPost; newPost = null; clearTimeout(badgeTimer); renderHeader(); if (np && counts[np.tk]) { pick(np.tk); select(np.id); } };
  }
  function startPolling() {
    if (poll.timer) return;
    poll.last = Date.now();
    poll.timer = setInterval(() => tick(false), POLL_MS);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - poll.last >= POLL_MS) tick(false); });
  }
  function tick(force) {
    if (!rawData || loadState !== "ok") return Promise.resolve("idle");
    if (!force && !tabShown()) return Promise.resolve("paused");
    if (poll.busy) return Promise.resolve("busy");
    poll.busy = true; poll.last = Date.now(); poll.n++;
    const done = (v) => { poll.busy = false; return v; };
    return fetch(POSTS_URL + "?t=" + Date.now(), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      if (!j || !Array.isArray(j.posts)) return "same";
      if (j.generated_at === rawData.generated_at && j.posts.length === rawData.posts.length) { renderHeader(); return "same"; }
      return fetch(ROD_URL + "?t=" + Date.now(), { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((rj) => { if (rj && rj.rows && typeof rj.rows === "object") rodData = rj.rows; return loadMinIndex(); })
        .then(() => { applyNew(j); return "changed"; });
    }).catch(() => "error").then(done, done);
  }
  function applyNew(j) {
    // posts that weren't there when the tab opened (or at the last refresh) light the badge; newest one wins
    const fresh = j.posts.map(normPost).filter((p) => p && seenIds && !seenIds.has(p.id)).sort((a, b) => b.ts.localeCompare(a.ts));
    seenIds = idSet(j);
    if (fresh.length) { const p = fresh[0]; newPost = { id: p.id, tk: p.tk, hm: p.hm, at: Date.now() }; clearTimeout(badgeTimer); badgeTimer = setTimeout(renderHeader, BADGE_MS + 50); }
    rawData = j; poll.changed++;
    MIN.cache = {}; LW.tk = null; // minute files may have grown too
    IC = build(rawData, pricesRef, rodData); builtFor = pricesRef; mountedFor = IC;
    if (!IC || !IC.posts.length || !$("#ic-tlist")) { const tab = root(); if (tab && tab.classList.contains("active")) { mountedFor = null; render({ prices: pricesRef }); } return; }
    counts = {}; IC.posts.forEach((p) => counts[p.tk] = (counts[p.tk] || 0) + 1);
    TICKERS = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b));
    if (!counts[S.tk]) S.tk = counts.NVDA ? "NVDA" : TICKERS[0];
    if (S.sel && !IC.posts.some((p) => p.id === S.sel)) S.sel = null;
    $("#ic-tselect").innerHTML = TICKERS.map((t) => `<option value="${esc(t)}">${esc(tkLabel(t))} (${counts[t]})</option>`).join("");
    renderHeader(); renderAll();
  }
  function renderLegend() {
    $("#ic-legend").innerHTML = `<b>Markers:</b> <span class="g bull">▲</span> bullish (below the bar) · <span class="g bear">▼</span> bearish (above) · <span class="g mixed">■</span> mixed · <span class="g joke" style="width:auto">●★</span> joke or promo post. ${S.inv ? "<b>Inverse is on:</b> bullish posts now show as bearish and the other way round. " : ""}${INTRA[S.tf] ? `On ${S.tf} each marker sits on the candle he posted in (posts outside market hours sit on the next session’s first candle). ` : ""}Hover a marker to read the post; click it to open the card. Drag to pan, scroll to zoom. “Inverse worked” means the stock went the other way from his take, measured ${MEAS[S.key].long}${S.key === "rd" ? "" : ", from the next market open"}.`;
  }
  function sortList(l) { const f = { new: (a, b) => b.ts.localeCompare(a.ts), old: (a, b) => a.ts.localeCompare(b.ts), big: (a, b) => Math.abs(b[S.key] ?? -1) - Math.abs(a[S.key] ?? -1), liked: (a, b) => b.likes - a.likes }[S.sort]; return l.slice().sort(f); }
  function renderCards() {
    const list = sortList(filtered()), box = $("#ic-cards"), more = $("#ic-more");
    $("#ic-p-title").textContent = `${S.tk === "SPY" ? "Market" : S.tk} posts (${list.length})`;
    $("#ic-found").innerHTML = `Showing ${Math.min(list.length, S.shown)} of ${list.length}${S.mo ? ` · ${MON[+S.mo.slice(5) - 1]}` : ""}${S.q ? ` · “${esc(S.q)}”` : ""}`;
    if (!list.length) { box.innerHTML = `<div class="empty"><b>No posts match.</b><br>${Object.values(S.cats).some(Boolean) ? "Try another month or clear the search." : "All post types are hidden. Turn a chip back on."}</div>`; more.hidden = true; return; }
    box.innerHTML = list.slice(0, S.shown).map((p) => cardHtml(p, S.inv, S.key)).join("");
    more.hidden = list.length <= S.shown; more.textContent = `Show ${Math.min(20, list.length - S.shown)} more`;
    $$(".card", box).forEach((c) => { c.classList.toggle("on", c.dataset.id === S.sel);
      c.onmouseenter = () => hl([c.dataset.id]); c.onmouseleave = () => hl(S.sel ? [S.sel] : []);
      c.onclick = (e) => { if (e.target.closest("a")) return; S.sel = c.dataset.id; $$(".card").forEach((x) => x.classList.toggle("on", x === c)); hl([S.sel]); }; });
  }
  function select(id) {
    S.sel = id; let list = sortList(filtered()), i = list.findIndex((p) => p.id === id);
    if (i < 0) { S.mo = ""; S.q = ""; $("#ic-f-mo").value = ""; $("#ic-f-q").value = ""; list = sortList(filtered()); i = list.findIndex((p) => p.id === id); }
    if (i >= S.shown) S.shown = i + 5; renderCards();
    const c = $(`.card[data-id="${CSS.escape(id)}"]`); if (c) c.scrollIntoView({ block: "nearest", behavior: "smooth" }); hl([id]);
  }
  const LV = [[2, "Very bullish (+2)", "bull"], [1, "Bullish (+1)", "bull"], [0, "Mixed (0)", "mixed"], [-1, "Bearish (−1)", "bear"], [-2, "Very bearish (−2)", "bear"]];
  function renderTable() {
    const tb = $("#ic-ttable"), m = mshort();
    $("#ic-trk-cap").innerHTML = `Doing the opposite “worked” when the stock went against his take ${MEAS[S.key].long}. Mixed and joke posts aren’t counted. Click a column to sort${S.view === "ticker" ? ", a row to open that ticker" : ""}.`;
    let rows, cols;
    if (S.view === "ticker") {
      rows = TICKERS.map((t) => { const ps = tkPosts(t), bu = ps.filter((p) => p.s > 0 && scorable(p)), be = ps.filter((p) => p.s < 0 && scorable(p)), w = tallyWorked(ps, S.key);
        return { t, n: ps.length, bu: bu.length, be: be.length, w, pc: w.t ? w.y / w.t : -1, ab: avg(bu.map((p) => p[S.key])), ar: avg(be.map((p) => p[S.key])), wt: w.w, np: !pxOf(t) }; }).filter((r) => r.n);
      cols = [["t", "Ticker"], ["n", "Posts"], ["bu", "Bullish"], ["be", "Bearish"], ["pc", `Inverse worked<small>${mafter()}</small>`], ["ab", `Avg move after bullish<small>${m}</small>`], ["ar", `Avg move after bearish<small>${m}</small>`], ["wt", "Waiting<small>too recent</small>"]];
    } else {
      const base = IC.posts.filter((p) => inRange(p) && !p.joke && !p.hype && (S.scope === "all" || p.tk === S.tk));
      rows = LV.map(([lvl, name, c]) => { const ps = base.filter((p) => p.s === lvl), rf = riseFall(ps, S.key), w = tallyWorked(ps, S.key);
        return { lvl, name, c, n: ps.length, r: rf.r, f: rf.f, w, pc: w.t ? w.y / w.t : -1, am: avg(ps.filter((p) => !p.noprice).map((p) => p[S.key])), wt: rf.w }; });
      cols = [["lvl", "How sure he sounded"], ["n", "Posts"], ["r", `Stock rose after<small>${m}</small>`], ["f", `Stock fell after<small>${m}</small>`], ["pc", `Inverse worked<small>${mafter()}</small>`], ["am", `Average move<small>${m}</small>`], ["wt", "Waiting<small>too recent</small>"]];
    }
    const [sk, sd] = S.tsort[S.view];
    rows.sort((a, b) => { let x = a[sk], y = b[sk]; if (x == null) x = -1e9; if (y == null) y = -1e9; return typeof x === "string" ? sd * x.localeCompare(y) : sd * (x - y); });
    const total = rows.length; if (S.view === "ticker" && !S.tall) rows = rows.slice(0, 12);
    const wcell = (r) => r.w.t ? `<b>${r.w.y}</b> of ${r.w.t} <span class="muted">(${Math.round(r.pc * 100)}%)</span><span class="wbar"><i style="width:${r.pc * 100}%"></i></span>` : '<span class="muted">—</span>';
    const avgCell = (v) => v == null ? '<span class="muted">—</span>' : pct(v);
    tb.innerHTML = `<thead><tr>${cols.map(([k, l], i) => `<th class="${i ? "r" : ""}" data-k="${k}" aria-sort="${k === sk ? (sd < 0 ? "descending" : "ascending") : "none"}" tabindex="0">${l}</th>`).join("")}</tr></thead><tbody>` +
      (S.view === "ticker" ? rows.map((r) => `<tr data-tk="${esc(r.t)}" class="${r.t === S.tk ? "on" : ""}"><td><b>${esc(tkLabel(r.t))}</b>${r.np ? ' <span class="muted">no prices</span>' : ""}</td><td class="r">${r.n}</td><td class="r pos">${r.bu}</td><td class="r neg">${r.be}</td><td class="r">${wcell(r)}</td><td class="r">${avgCell(r.ab)}</td><td class="r">${avgCell(r.ar)}</td><td class="r muted">${r.wt || ""}</td></tr>`).join("")
        : rows.map((r) => `<tr><td><span class="sent ${r.c}">${GLYPH[r.c]} ${r.name}</span></td><td class="r">${r.n}</td><td class="r">${r.r}</td><td class="r">${r.f}</td><td class="r">${r.lvl === 0 ? '<span class="muted">not counted (no side)</span>' : wcell(r)}</td><td class="r">${avgCell(r.am)}</td><td class="r muted">${r.wt || ""}</td></tr>`).join("")) + "</tbody>";
    if (S.view === "ticker" && total > 12) tb.insertAdjacentHTML("beforeend", `<tfoot><tr><td colspan="8"><button type="button" class="btn small" id="ic-t-all">${S.tall ? "Show top 12 only" : `Show all ${total} tickers`}</button> <span class="muted">Tickers with one post are mostly noise.</span></td></tr></tfoot>`);
    const ta = $("#ic-t-all"); if (ta) ta.onclick = () => { S.tall = !S.tall; renderTable(); };
    $$("th", tb).forEach((th) => { const go = () => { const k = th.dataset.k, cur = S.tsort[S.view]; S.tsort[S.view] = [k, cur[0] === k ? -cur[1] : (k === "t" ? 1 : -1)]; renderTable(); };
      th.onclick = go; th.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }; });
    if (S.view === "ticker") $$("tbody tr", tb).forEach((tr) => tr.onclick = () => { pick(tr.dataset.tk); scrollTo({ top: 0, behavior: "smooth" }); });
    $("#ic-t-scope").hidden = S.view !== "conv";
    seg($("#ic-t-scope"), [["all", "All tickers"], ["one", `Only ${esc(tkLabel(S.tk))}`]], S.scope, (v) => { S.scope = v; renderTable(); }, "", "Table scope");
  }
  function renderAll() {
    renderList(); renderFocus(); renderChips(); renderChart(); renderCards(); renderTable();
    const mos = [...new Set(tkPosts(S.tk).map((p) => p.date.slice(0, 7)))].sort().reverse();
    $("#ic-f-mo").innerHTML = '<option value="">Any month</option>' + mos.map((mo) => `<option value="${mo}">${MON[+mo.slice(5) - 1]} ${mo.slice(0, 4)}</option>`).join(""); $("#ic-f-mo").value = S.mo;
  }
  function mount() {
    counts = {}; IC.posts.forEach((p) => counts[p.tk] = (counts[p.tk] || 0) + 1);
    TICKERS = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b));
    const h = /(?:^|[#&])t=([A-Za-z0-9.\-^=]+)/.exec(location.hash);
    const want = h && /(?:^|[#&])tab=cramer(?:&|$)/.test(location.hash) ? h[1].toUpperCase() : null;
    if (!counts[S.tk]) S.tk = counts.NVDA ? "NVDA" : TICKERS[0];
    if (want && counts[want]) S.tk = want;
    dropChart(); shell();
    seg($("#ic-c-meas"), [["rd", "Rest of day"], ["r1", "Next day"], ["r5", "1 week"], ["r20", "1 month"]], S.key, (v) => { S.key = v; renderAll(); }, "", "Measure after");
    seg($("#ic-c-inv"), [["raw", "His take"], ["inv", "Inverse"]], S.inv ? "inv" : "raw", (v) => { S.inv = v === "inv"; renderChips(); renderChart(); renderCards(); }, "inv", "Show his take or the inverse");
    seg($("#ic-c-range"), [["3m", "3 months"], ["6m", "6 months"], ["ytd", "This year"]], S.range, (v) => { S.range = v; renderAll(); }, "", "Range");
    seg($("#ic-t-view"), [["ticker", "By ticker"], ["conv", "By how sure he sounded"]], S.view, (v) => { S.view = v; renderTable(); }, "", "Table view");
    $("#ic-tselect").innerHTML = TICKERS.map((t) => `<option value="${esc(t)}">${esc(tkLabel(t))} (${counts[t]})</option>`).join(""); $("#ic-tselect").onchange = (e) => pick(e.target.value);
    $("#ic-tsearch").oninput = (e) => { S.tq = e.target.value; renderList(); };
    $("#ic-f-mo").onchange = (e) => { S.mo = e.target.value; S.shown = 20; renderChips(); renderChart(); renderCards(); };
    $("#ic-f-sort").value = S.sort; $("#ic-f-sort").onchange = (e) => { S.sort = e.target.value; renderCards(); };
    let qt; $("#ic-f-q").oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { S.q = e.target.value; S.shown = 20; renderChips(); renderChart(); renderCards(); }, 150); };
    $("#ic-more").onclick = () => { S.shown += 20; renderCards(); };
    renderHeader(); renderAll();
  }

  /* ---------- entry: v2.js calls render({prices}) whenever the tab is shown ---------- */
  function render(o) {
    pricesRef = o && o.prices;
    const tab = root(); if (!tab) return;
    if (loadState === "idle") { skeleton(); load(); return; }
    if (loadState === "loading") { if (!tab.querySelector(".skel")) skeleton(); return; }
    if (loadState === "missing") { IC = null; stateBox("<b>Cramer data isn't in yet.</b><br>Ticker Tracker's nightly run adds it."); return; }
    if (loadState === "bad") { IC = null; stateBox("<b>Cramer data isn't in yet.</b><br>The Cramer data file is there but couldn't be read. Ticker Tracker's nightly run rewrites it."); return; }
    if (!IC || builtFor !== pricesRef) { IC = build(rawData, pricesRef, rodData); builtFor = pricesRef; if (!IC) { loadState = "bad"; render(o); return; } mountedFor = null; }
    if (!IC.posts.length) { stateBox("<b>Cramer data isn't in yet.</b><br>The file has no scored posts so far. Ticker Tracker's nightly run adds them."); return; }
    if (mountedFor !== IC || !$("#ic-tlist")) { mountedFor = IC; mount(); }
    if (poll.timer && Date.now() - poll.last >= POLL_MS) tick(false);
  }
  let mountedFor = null;
  // NEW badge on the tab for 2 weeks
  function etToday() { try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()); } catch (e) { return new Date().toISOString().slice(0, 10); } }
  function badge() { const b = document.querySelector('.tabs button[data-tab="cramer"] .new'); if (b && etToday() > NEW_UNTIL) b.remove(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", badge); else badge();
  // read-only hook for tests/inc14: current markers and where a marker's bar sits on screen
  function chartInfo(id) {
    if (!LW.chart || !LW.mk) return null;
    const p = id ? LW.byId.get(id) : null, out = { markers: LW.mk.markers().map((m) => ({ id: m.id, time: m.time, shape: m.shape, position: m.position, color: m.color, size: m.size })), tf: S.tf, bars: (LW.bars || []).length, first: LW.bars && LW.bars.length ? LW.bars[0][0] : null, last: LW.bars && LW.bars.length ? LW.bars[LW.bars.length - 1][0] : null };
    if (p) { const b = (LW.bars || []).find((x) => x[0] === p._t); out.x = LW.chart.timeScale().timeToCoordinate(p._t); if (b) { out.yLow = LW.candles.priceToCoordinate(b[3]); out.yHigh = LW.candles.priceToCoordinate(b[2]); } }
    return out;
  }
  // test hook (Inc 14.2): Rest of day coverage over the loaded posts, and one post's rd fields
  function rdInfo(id) {
    if (!IC) return null;
    if (id) { const p = IC.posts.find((x) => x.id === id); return p ? { rd: p.rd, rd_note: p.rd_note, session: p.session, rd_date: p.rd_date, post_price: p.post_price, post_price_time: p.post_price_time, post_res: p.post_res, day_close: p.day_close } : null; }
    const c = { rows: IC.posts.length, with_value: 0, waiting: 0, "no intraday data": 0, "no price data": 0, rod: !!rodData };
    IC.posts.forEach((p) => { if (p.rd != null) { c.with_value++; c[p.session] = (c[p.session] || 0) + 1; if (p.session === "from post") c[p.post_res] = (c[p.post_res] || 0) + 1; } else if (p.rd_note) c[p.rd_note] = (c[p.rd_note] || 0) + 1; });
    return c;
  }
  // test hooks (Inc 15)
  const state = () => ({ tk: S.tk, inv: S.inv, tf: S.tf, sel: S.sel, rows: IC ? IC.posts.length : 0, generated_at: rawData && rawData.generated_at, polls: poll.n, changed: poll.changed,
    badge: newPost ? Object.assign({}, newPost) : null, minute: MIN.tickers ? [...MIN.tickers] : null, hasMin: hasMin(S.tk) });
  const ageBadge = (ms) => { if (newPost) newPost.at -= ms; renderHeader(); };
  window.CramerTab = { render, build, computeMoves, normPost, chartInfo, rdInfo, tick, state, ageBadge, intraBars: (t, tf) => { const m = minRec(t); return m && m.status === "ok" ? intraBars(m, INTRA[tf]) : null; } };
})();
