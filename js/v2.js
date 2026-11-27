/* Creator Calls — Ticker Timeline. Reads ./data/*.json in the browser; no build step. */
(() => {
  "use strict";
  const cfg = Object.assign({
    dataUrl: "./data/mentions.json", scoresUrl: "./data/scores.json",
    insightsUrl: "./data/insights.json", pricesUrl: "./data/prices.json",
    holdings: [],
  }, window.DASHBOARD_CONFIG || {});
  const SPK = window.SpeakerTags;
  const DEFAULT_HOLDINGS = (cfg.holdings || []).map((t) => String(t).trim().toUpperCase()).filter(Boolean);
  const LS_HOLD = "creatorCalls.holdings.v1";
  const LS_LEGEND = "creatorCalls.legend.v1";
  const LEGEND_KEYS = ["candles", "s20", "s50", "bullish", "bearish", "mixed", "flip"];
  const LEGEND_DEFAULT = { candles: true, s20: true, s50: true, bullish: true, bearish: true, mixed: true, flip: true };
  function loadHoldings() {
    try {
      const raw = localStorage.getItem(LS_HOLD);
      if (raw == null) return DEFAULT_HOLDINGS.slice();
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return DEFAULT_HOLDINGS.slice();
      const out = [];
      arr.forEach((t) => { t = String(t || "").trim().toUpperCase(); if (t && !out.includes(t)) out.push(t); });
      return out;
    } catch (e) { return DEFAULT_HOLDINGS.slice(); }
  }
  function saveHoldings(list) {
    try { localStorage.setItem(LS_HOLD, JSON.stringify(list)); } catch (e) {}
  }
  function loadLegend() {
    try {
      const raw = localStorage.getItem(LS_LEGEND);
      if (raw == null) return { ...LEGEND_DEFAULT };
      const o = JSON.parse(raw);
      const out = { ...LEGEND_DEFAULT };
      LEGEND_KEYS.forEach((k) => { if (typeof o[k] === "boolean") out[k] = o[k]; });
      return out;
    } catch (e) { return { ...LEGEND_DEFAULT }; }
  }
  function saveLegend(leg) {
    try { localStorage.setItem(LS_LEGEND, JSON.stringify(leg)); } catch (e) {}
  }
  let HOLDINGS = loadHoldings();
  const SENT = ["bullish", "bearish", "mixed", "neutral", "unknown"];
  const RET_COL = { up: "#3ecf8e", down: "#f06470" };
  function withAlpha(hex, a) {
    const h = String(hex || "").replace("#", "");
    const n = parseInt(h.length === 3 ? h[0]+h[0]+h[1]+h[1]+h[2]+h[2] : h, 16);
    if (!Number.isFinite(n)) return hex;
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  const SENT_DEFAULT = {
    bullish: "#4CAF50", bearish: "#FFFFFF", bearishOutline: "#0e1117",
    mixed: "#e0b34c", neutral: "#8a94a6", unknown: "#5f6a7d",
  };
  const SENT_COL = Object.assign({}, SENT_DEFAULT, (cfg.sentiment || {}));
  const COL = {
    bullish: SENT_COL.bullish, bearish: SENT_COL.bearish, mixed: SENT_COL.mixed,
    neutral: SENT_COL.neutral, unknown: SENT_COL.unknown,
  };
  const BEAR_OUTLINE = SENT_COL.bearishOutline || "#0e1117";
  const CANDLE_DEFAULT = {
    upBody: "rgba(76,175,80,0.5)", downBody: "rgba(255,255,255,0.5)",
    upBorder: "#4CAF50", downBorder: "#FFFFFF",
    upWick: "#4CAF50", downWick: "#FFFFFF",
  };
  const CANDLE = Object.assign({}, CANDLE_DEFAULT, (cfg.candles || {}));
  function applyCandleCssVars() {
    const s = document.documentElement.style;
    s.setProperty("--candle-up-body", CANDLE.upBody);
    s.setProperty("--candle-down-body", CANDLE.downBody);
    s.setProperty("--candle-up-border", CANDLE.upBorder);
    s.setProperty("--candle-down-border", CANDLE.downBorder);
    s.setProperty("--candle-up-wick", CANDLE.upWick);
    s.setProperty("--candle-down-wick", CANDLE.downWick);
  }
  function applySentimentCssVars() {
    const s = document.documentElement.style;
    s.setProperty("--sent-bull", COL.bullish);
    s.setProperty("--sent-bear", COL.bearish);
    s.setProperty("--sent-bear-outline", BEAR_OUTLINE);
    s.setProperty("--mixed", COL.mixed);
  }
  function paintLegendSentiment() {
    const setFill = (sel, color, outline) => {
      document.querySelectorAll(sel).forEach((el) => {
        el.setAttribute("fill", color);
        if (outline) {
          el.setAttribute("stroke", outline);
          el.setAttribute("stroke-width", "1");
        } else {
          el.removeAttribute("stroke");
          el.removeAttribute("stroke-width");
        }
      });
    };
    setFill('#chart-legend .leg-btn[data-layer="bullish"] .leg-ico-mark path', COL.bullish);
    setFill('#chart-legend .leg-btn[data-layer="bearish"] .leg-ico-mark path', COL.bearish, BEAR_OUTLINE);
    setFill('#chart-legend .leg-btn[data-layer="mixed"] .leg-ico-mark path', COL.mixed);
  }
  applyCandleCssVars();
  applySentimentCssVars();
  const GLYPH = { bullish: "▲", bearish: "▼", mixed: "◆", neutral: "●", unknown: "·" };
  const TAG_LABEL = { ahead: "ahead of move", after: "after the move", no_follow_through: "no follow-through", pending: "pending", no_price: "no price data" };
  const SHORT_TAG = { ahead: "ahead", after: "after", no_follow_through: "no follow", pending: "pending", no_price: "no price" };
  const FLIP = "#f5c451";
  let THIN = 10;

  const state = {
    mentions: [], scores: null, insights: null, prices: null, pricesErr: null,
    from: "", to: "", minDate: "", maxDate: "", creators: null, ticker: "", sentiment: "",
    holdings: false, basis: "raw", tab: "timeline", focus: null, search: "", tf: "D",
    legend: loadLegend(),
    sort: { key: "date", dir: -1 },
  };
  const charts = {};
  const SMA20 = "#4ea1ff", SMA50 = "#b07cff";
  const MARK_SCALE = 0.6;
  const TIMEFRAMES = ["D", "W", "M"];  // public snapshot: daily data only
  const lw = { chart: null, candles: null, s20: null, s50: null, bars: [], barIdx: {}, openIdx: {}, skipLogged: false };

  /* ---------- helpers ---------- */
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pct = (x, d = 0) => (x == null || Number.isNaN(x)) ? "—" : `${(x * 100).toFixed(d)}%`;
  const spct = (x, d = 1) => (x == null || Number.isNaN(x)) ? "—" : `${x > 0 ? "+" : ""}${(x * 100).toFixed(d)}%`;
  const uniq = (a) => Array.from(new Set(a)).sort((x, y) => x.localeCompare(y));
  const isHold = (t) => HOLDINGS.includes(t);
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const fmtD = (d) => { if (!d) return "—"; const [, m, dd] = d.split("-"); return `${MON[+m - 1]} ${+dd}`; };
  const fmtLong = (d) => {
    if (!d) return "—";
    const [y, m, dd] = String(d).split("-");
    if (!y || !m || !dd) return String(d);
    return `${MON[+m - 1]} ${+dd}, ${y}`;
  };
  function callTimestampSec(c) {
    // Only the mention's t field counts. A missing t must show "Watch video"
    // even if the stored url already has a t= query (QA sibling with t: null).
    if (c && c.t != null && c.t !== "" && Number.isFinite(Number(c.t))) {
      const n = Math.floor(Number(c.t));
      if (n >= 0) return n;
    }
    return null;
  }
  function watchLabel(sec) {
    if (sec == null) return "Watch video";
    if (sec >= 3600) {
      const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
      return `Watch at ${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }
    return `Watch at ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
  }
  function sentWord(s) {
    const v = String(s || "").trim();
    return v ? v.charAt(0).toUpperCase() + v.slice(1) : "—";
  }
  const spy = () => state.basis === "spy";

  function status(msg, err) {
    const el = $("status");
    if (!msg) { el.hidden = true; return; }
    el.hidden = false; el.textContent = msg; el.classList.toggle("error", !!err);
  }
  async function fetchJson(url) {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) throw new Error(`${r.status} ${r.statusText} for ${url}`);
    return r.json();
  }
  function retCell(x, pending, extra = "") {
    if (pending) return `<span class="pending">pending</span>`;
    if (x == null) return `<span class="dim" title="missing data">—</span>`;
    const cls = x > 0 ? "pos" : x < 0 ? "neg" : "";
    return `<span class="${cls}">${spct(x)}</span>${extra}`;
  }
  function hitGlyph(c, key, pendKey) {
    if (!c.directional) return "";
    if (c[pendKey] || c[key] == null) return "";
    return c[key] ? ` <span class="pos" title="call was right">✓</span>` : ` <span class="neg" title="call was wrong">✗</span>`;
  }
  function hitCell(v, pending, directional = true) {
    if (!directional) return `<span class="dim">not scored</span>`;
    if (pending) return `<span class="pending">pending</span>`;
    if (v == null) return `<span class="dim">—</span>`;
    return v ? `<span class="pos">✓ hit</span>` : `<span class="neg">✗ miss</span>`;
  }
  const sentBadge = (s, flip) => `<span class="sent ${SENT.includes(s) ? s : "unknown"}">${GLYPH[s] || "·"} ${esc(s || "—")}</span>${flip ? `<span class="flipmark" title="flip: ${esc(TAG_LABEL[flip] || flip)}">⟲</span>` : ""}`;
  const tickerCell = (t) => `<b>${esc(t)}</b>${isHold(t) ? '<span class="held">★ held</span>' : ""}`;
  const link = (u, txt = "Watch") => u ? `<a href="${esc(u)}" target="_blank" rel="noreferrer">${txt}</a>` : "—";
  function maBadge(c) {
    const b = (v, n) => v == null ? `<span class="ma na" title="not enough history for the ${n}-day average">${n} ?</span>`
      : `<span class="ma ${v ? "up" : "dn"}" title="price was ${v ? "above" : "below"} its ${n}-day average at the call">${n}${v ? "▲" : "▼"}</span>`;
    if (!c.has_price) return `<span class="dim">no price</span>`;
    return b(c.above_sma20, 20) + b(c.above_sma50, 50);
  }
  function rate(rows, key) {
    const xs = rows.filter((c) => c[key] != null);
    return { r: xs.length ? xs.filter((c) => c[key]).length / xs.length : null, n: xs.length, k: xs.filter((c) => c[key]).length };
  }
  const thinBadge = (n) => n < THIN ? ` <span class="thin" title="fewer than ${THIN} scored calls">too few to trust</span>` : "";

  /* ---------- creator selection ---------- */
  function allCreatorNames() { return uniq(state.mentions.map((r) => r.channel)); }
  function isAllCreators() { return state.creators == null; }
  function isNoneCreators() { return Array.isArray(state.creators) && state.creators.length === 0; }
  function isSingleCreator() { return Array.isArray(state.creators) && state.creators.length === 1; }
  function creatorSelected(name) { return isAllCreators() || (!!state.creators && state.creators.includes(name)); }
  function sameCreators(a, b) {
    if (a === b) return true;
    if (a == null || b == null) return a == null && b == null;
    if (a.length !== b.length) return false;
    const sa = a.slice().sort(), sb = b.slice().sort();
    return sa.every((x, i) => x === sb[i]);
  }
  function normalizeSel(names) {
    const known = new Set(allCreatorNames());
    const seen = new Set();
    const out = [];
    (names || []).forEach((n) => {
      if (!n || !known.has(n) || seen.has(n)) return;
      seen.add(n); out.push(n);
    });
    if (!out.length) return null; // unknown-only or empty → All (URL rule)
    if (out.length === known.size && known.size > 0) return null;
    return out;
  }
  function creatorBtnLabel() {
    if (isAllCreators()) return "All creators";
    if (isNoneCreators()) return "No creators";
    if (state.creators.length === 1) return state.creators[0];
    return `${state.creators.length} creators`;
  }
  function creatorChipText() {
    if (isAllCreators()) return "";
    if (isNoneCreators()) return "Creators: 0 ✕";
    if (state.creators.length === 1) return `Creator: ${state.creators[0]} ✕`;
    return `Creators: ${state.creators.length} ✕`;
  }
  function creatorLink(name) {
    return `<button type="button" class="creator-link" data-creator="${esc(name)}">${esc(name)}</button>`;
  }
  function emptyCreatorMsg() { return isNoneCreators() ? "No creators selected" : null; }
  function setCreators(next) {
    if (next == null) state.creators = null;
    else if (!next.length) state.creators = [];
    else state.creators = normalizeSel(next) === null && next.length && next.length === allCreatorNames().length ? null : (normalizeSel(next) ?? (next.length ? [] : null));
    // normalizeSel returns null for All (all names or none known). Explicit empty stays None.
    if (Array.isArray(next) && next.length === 0) state.creators = [];
    else if (next == null) state.creators = null;
    else {
      const known = new Set(allCreatorNames());
      const seen = new Set();
      const out = [];
      next.forEach((n) => { if (n && known.has(n) && !seen.has(n)) { seen.add(n); out.push(n); } });
      state.creators = (out.length === 0) ? null : (out.length === known.size ? null : out);
    }
  }
  function clickCreator(name, additive) {
    if (!name) return;
    if (additive) {
      if (isAllCreators()) {
        setCreators(allCreatorNames().filter((n) => n !== name));
      } else if (isNoneCreators()) {
        setCreators([name]);
      } else if (state.creators.includes(name)) {
        setCreators(state.creators.filter((n) => n !== name));
      } else {
        setCreators(state.creators.concat([name]));
      }
    } else {
      setCreators([name]);
    }
    syncCreatorUI();
    renderActive();
  }

  /* ---------- filters ---------- */
  function inFilters(row, { ignoreTicker = false, ignoreSent = false, ignoreCreator = false } = {}) {
    if (state.from && row.date && row.date < state.from) return false;
    if (state.to && row.date && row.date > state.to) return false;
    if (!ignoreCreator) {
      if (isNoneCreators()) return false;
      if (!isAllCreators() && !state.creators.includes(row.channel)) return false;
    }
    if (!ignoreSent && state.sentiment && row.sentiment !== state.sentiment) return false;
    if (state.holdings && !isHold(row.ticker)) return false;
    if (!ignoreTicker && state.ticker && row.ticker !== state.ticker) return false;
    return true;
  }
  const allCalls = () => (state.scores && Array.isArray(state.scores.calls)) ? state.scores.calls : [];
  const fCalls = (o) => allCalls().filter((c) => inFilters(c, o));
  /* scored subsets, honoring the Raw / vs SPY basis */
  function scored(rows) {
    // Inc 14: hit rates and bull/bear counts use host calls only; a joint broadcast counts once.
    const d = SPK.dedupeJoint(rows.filter(SPK.isHost), false).filter((c) => c.directional);
    return {
      d,
      h5: spy() ? rate(d.filter((c) => !c.pending_5d && c.ex_5d != null), "hit_5d_spy") : rate(d.filter((c) => !c.pending_5d), "hit_5d"),
      h1: spy() ? rate(d.filter((c) => !c.pending_1d && c.ex_1d != null), "hit_1d_spy") : rate(d.filter((c) => !c.pending_1d), "hit_1d"),
      hs: rate(d.filter((c) => !c.pending_5d && c.ex_5d != null), "hit_5d_spy"),
      ht: spy() ? rate(d.filter((c) => !c.pending_td && c.ex_td != null), "hit_td_spy") : rate(d.filter((c) => !c.pending_td), "hit_td"),
      pending: d.filter((c) => c.pending_5d).length,
    };
  }

  /* ---------- prices ---------- */
  const barsOf = (t) => (state.prices && state.prices.bars && state.prices.bars[t]) || null;
  function barTime(b) {
    if (!b) return null;
    if (b.time != null && b.time !== "") {
      const n = typeof b.time === "number" ? b.time : Number(b.time);
      return Number.isFinite(n) ? n : b.time;
    }
    return b.date;
  }
  // UTC midnight of YYYY-MM-DD — the same instant Lightweight Charts uses for a business-day bar.
  function utcDayStart(dateStr) {
    const [y, m, d] = String(dateStr || "").slice(0, 10).split("-").map(Number);
    if (!y || !m || !d) return null;
    return Math.floor(Date.UTC(y, m - 1, d) / 1000);
  }
  function coordTime(b) {
    if (!b) return null;
    return (b.time != null && b.time !== "") ? barTime(b) : (utcDayStart(b.date) ?? b.date);
  }
  function asUnix(t) {
    if (t == null || t === "") return null;
    if (typeof t === "number" && Number.isFinite(t)) return t;
    if (typeof t === "string") return utcDayStart(t);
    if (typeof t === "object" && t.year) return Math.floor(Date.UTC(t.year, (t.month || 1) - 1, t.day || 1) / 1000);
    return null;
  }
  function isIntraday(tf) { return tf === "15m" || tf === "1h"; }
  function weekKey(dateStr) {
    const [y, m, d] = String(dateStr || "").slice(0, 10).split("-").map(Number);
    if (!y || !m || !d) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = dt.getUTCDay();
    const delta = dow === 0 ? -6 : 1 - dow;
    dt.setUTCDate(dt.getUTCDate() + delta);
    return dt.toISOString().slice(0, 10);
  }
  function monthKey(dateStr) {
    const s = String(dateStr || "").slice(0, 7);
    return /^\d{4}-\d{2}$/.test(s) ? s + "-01" : null;
  }
  function aggregateBars(daily, keyFn) {
    const groups = new Map();
    (daily || []).forEach((b) => {
      if (!b || !b.date) return;
      const k = keyFn(b.date);
      if (!k) return;
      const g = groups.get(k);
      if (!g) {
        groups.set(k, { date: k, time: utcDayStart(k), open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume || 0 });
      } else {
        if (typeof b.high === "number") g.high = (g.high == null) ? b.high : Math.max(g.high, b.high);
        if (typeof b.low === "number") g.low = (g.low == null) ? b.low : Math.min(g.low, b.low);
        if (typeof b.close === "number") g.close = b.close;
        if (typeof b.volume === "number") g.volume = (g.volume || 0) + b.volume;
      }
    });
    return Array.from(groups.values()).sort((a, b) => a.date < b.date ? -1 : 1);
  }
  const intraCache = {};
  const intraIndex = { promise: null, data: null };
  function loadIntraIndex() {
    if (intraIndex.data) return Promise.resolve(intraIndex.data);
    if (intraIndex.promise) return intraIndex.promise;
    intraIndex.promise = Promise.resolve(null).then((d) => {  // public snapshot: no intraday data
      intraIndex.data = d || {};
      return intraIndex.data;
    }).catch(() => {
      intraIndex.data = {};
      return intraIndex.data;
    });
    return intraIndex.promise;
  }
  function intraIndexHas(t, tf) {
    const d = intraIndex.data;
    if (!d) return null;
    const folder = intraFolder(tf);
    const jobs = d.jobs || [];
    const job = jobs.find((j) => j.interval === folder || (folder === "60m" && (j.interval === "1h" || j.interval === "60m")));
    if (!job) return null;
    if ((job.succeeded || []).includes(t)) return true;
    if ((job.failed || []).some((x) => (x && (x.ticker || x)) === t)) return false;
    return null;
  }
  const etFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
    hourCycle: "h23",
  });
  function intraFolder(tf) { return tf === "15m" ? "15m" : "60m"; }
  function intraKey(t, tf) { return intraFolder(tf) + ":" + t; }
  function intraFileUrl(t, tf) { return null; }  // public snapshot: no intraday files
  function unpackIntraBars(raw) {
    const rows = Array.isArray(raw) ? raw : (raw && raw.bars) || [];
    const out = [];
    for (const row of rows) {
      let ts, o, h, l, c;
      if (Array.isArray(row)) [ts, o, h, l, c] = row;
      else { ts = row.time; o = row.open; h = row.high; l = row.low; c = row.close; }
      if (![ts, o, h, l, c].every((x) => typeof x === "number" && Number.isFinite(x))) continue;
      const parts = {};
      etFmt.formatToParts(new Date(ts * 1000)).forEach((p) => { parts[p.type] = p.value; });
      const date = parts.year + "-" + parts.month + "-" + parts.day;
      const et = date + "T" + parts.hour + ":" + parts.minute + ":" + parts.second;
      // Inc 10: regular session only, 9:30 AM to 4 PM ET (bar start >= 09:30 and < 16:00).
      const hm = parts.hour + parts.minute;
      if (hm < "0930" || hm >= "1600") continue;
      out.push({ time: ts, date, et, open: o, high: h, low: l, close: c });
    }
    return out;
  }
  function intraRec(t, tf) { return intraCache[intraKey(t, tf)] || null; }
  function loadIntra(t, tf) {
    if (!t || !isIntraday(tf)) return Promise.resolve(null);
    const key = intraKey(t, tf);
    const cur = intraCache[key];
    if (cur && (cur.status === "ok" || cur.status === "missing" || cur.status === "error")) return Promise.resolve(cur);
    if (cur && cur.promise) return cur.promise;
    const rec = { status: "loading", bars: [], firstDate: null, error: null, promise: null };
    rec.promise = loadIntraIndex().then(() => {
      if (intraIndexHas(t, tf) === false) {
        rec.status = "missing";
        rec.error = "not in index";
        return rec;
      }
      return Promise.resolve({ ok: false, status: 404, statusText: "not in public snapshot" }).then(async (r) => {
        if (!r.ok) {
          rec.status = "missing";
          rec.error = r.status + " " + r.statusText;
          return rec;
        }
        const data = await r.json();
        rec.bars = unpackIntraBars(data);
        rec.firstDate = rec.bars.length ? rec.bars[0].date : null;
        rec.status = rec.bars.length ? "ok" : "missing";
        if (!rec.bars.length) rec.error = "empty file";
        return rec;
      });
    }).catch((e) => {
      rec.status = "error";
      rec.error = (e && e.message) ? e.message : String(e);
      return rec;
    });
    intraCache[key] = rec;
    return rec.promise;
  }
  function intraError(t, tf) {
    const rec = intraRec(t, tf);
    if (!rec) return null;
    if (rec.status === "missing" || rec.status === "error") return rec.error || "not available";
    return null;
  }
  function intraPending(t, tf) {
    if (!t || !isIntraday(tf)) return false;
    const rec = intraRec(t, tf);
    return !rec || rec.status === "loading";
  }
  function barsFor(t, tf) {
    tf = tf || state.tf || "D";
    if (tf === "W") return aggregateBars(barsOf(t), weekKey);
    if (tf === "M") return aggregateBars(barsOf(t), monthKey);
    if (isIntraday(tf)) {
      const rec = intraRec(t, tf);
      return (rec && rec.status === "ok") ? rec.bars : [];
    }
    return barsOf(t) || [];
  }
  function isOpenBar(b) { return !!(b && b.et && /T09:30:00$/.test(b.et)); }
  function indexBars(bars) {
    lw.bars = bars;
    lw.barIdx = {};
    lw.openIdx = {};
    bars.forEach((b, i) => {
      const k = coordTime(b);
      if (k != null) lw.barIdx[k] = i;
      if (b.date) lw.barIdx[b.date] = i;
      if (b.time != null && b.time !== "") lw.barIdx[b.time] = i;
      if (b.date && isOpenBar(b) && lw.openIdx[b.date] == null) lw.openIdx[b.date] = i;
    });
  }
  function smaLine(bars, n) {
    const out = []; let sum = 0;
    for (let i = 0; i < bars.length; i++) {
      sum += bars[i].close; if (i >= n) sum -= bars[i - n].close;
      if (i >= n - 1) out.push({ time: coordTime(bars[i]), value: sum / n });
    }
    return out;
  }
  function chg(bars, k = 5) { return bars && bars.length > k ? bars[bars.length - 1].close / bars[bars.length - 1 - k].close - 1 : null; }
  function spark(vals, w = 76, h = 22) {
    if (!vals || vals.length < 2) return `<span class="dim" style="font-size:10px">no price data</span>`;
    const mn = Math.min(...vals), mx = Math.max(...vals), r = mx - mn || 1;
    const up = vals[vals.length - 1] >= vals[0];
    const pts = vals.map((v, i) => `${(i / (vals.length - 1) * w).toFixed(1)},${(h - 2 - (v - mn) / r * (h - 4)).toFixed(1)}`).join(" ");
    return `<svg class="${up ? "pos" : "neg"}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="1.3" points="${pts}"/></svg>`;
  }

  /* ---------- timeline: ticker list ---------- */
  function tickerRows() {
    const src = allCalls().length ? allCalls() : state.mentions;
    const m = new Map();
    src.filter((c) => inFilters(c, { ignoreTicker: true, ignoreSent: true })).forEach((c) => {
      if (state.ticker && c.ticker !== state.ticker) return;
      if (!m.has(c.ticker)) m.set(c.ticker, { t: c.ticker, n: 0, bull: 0, bear: 0, flips: 0 });
      const r = m.get(c.ticker); r.n++;
      if (c.sentiment === "bullish") r.bull++; else if (c.sentiment === "bearish") r.bear++;
      if (c.is_flip) r.flips++;
    });
    return Array.from(m.values()).sort((a, b) => b.n - a.n || a.t.localeCompare(b.t));
  }
  function renderList() {
    const rows = tickerRows();
    if (state.ticker) state.focus = state.ticker;
    if (!state.focus) {
      const first = rows.find((r) => barsOf(r.t)) || rows[0];
      state.focus = first ? first.t : null;
    }
    const q = state.search.trim().toUpperCase();
    const shown = q ? rows.filter((r) => r.t.includes(q)) : rows;
    $("tlist").innerHTML = shown.map((r) => {
      const b = barsOf(r.t);
      const c5 = chg(b);
      const tot = r.bull + r.bear;
      return `<div class="titem${r.t === state.focus ? " sel" : ""}" data-t="${esc(r.t)}" role="button" tabindex="0">
        <div><span class="tk">${esc(r.t)}${isHold(r.t) ? '<span class="star" title="in My holdings">★</span>' : ""}</span>
          <div class="meta">${r.n} mention${r.n === 1 ? "" : "s"}${r.flips ? ` · <span style="color:#f5c451" title="flips">⟲${r.flips}</span>` : ""}</div></div>
        <div class="sp">${spark(b ? b.slice(-30).map((x) => x.close) : null)}<div class="chg ${c5 > 0 ? "pos" : c5 < 0 ? "neg" : "dim"}">${c5 == null ? "" : spct(c5)}</div></div>
        <div class="row2"><span class="sent bullish">▲${r.bull}</span><span class="split">${tot ? `<i class="b" style="width:${r.bull / tot * 100}%"></i><i class="s" style="width:${r.bear / tot * 100}%"></i>` : ""}</span><span class="sent bearish">▼${r.bear}</span></div>
      </div>`;
    }).join("") || `<p class="caption">${emptyCreatorMsg() || "No tickers match."}</p>`;
  }

  /* ---------- timeline: chart ---------- */
  // Inc 10: intraday times read in America/New_York; daily/W/M bars stay as UTC-midnight session dates.
  const MON_ET = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const etHM = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  function etParts(sec) {
    const o = {}; etHM.formatToParts(new Date(sec * 1000)).forEach((p) => { o[p.type] = p.value; }); return o;
  }
  function crossTimeLabel(t) {
    const sec = asUnix(t); if (sec == null) return "";
    if (isIntraday(state.tf || "D")) { const p = etParts(sec); return `${p.month} ${p.day} ${p.hour}:${p.minute} ET`; }
    const d = new Date(sec * 1000);
    return `${MON_ET[d.getUTCMonth()]} ${d.getUTCDate()} '${String(d.getUTCFullYear()).slice(2)}`;
  }
  function axisTickMark(t, type) {
    if (!isIntraday(state.tf || "D")) return null;
    const sec = asUnix(t); if (sec == null) return null;
    const p = etParts(sec);
    if (type === 0) return String(new Date(sec * 1000).getUTCFullYear());
    if (type === 1) return p.month;
    if (type === 2) return `${p.month} ${p.day}`;
    return `${p.hour}:${p.minute}`;
  }
  function ensureChart() {
    if (lw.chart || typeof LightweightCharts === "undefined") return;
    const L = LightweightCharts;
    lw.chart = L.createChart($("chart"), {
      autoSize: true,
      layout: { background: { type: "solid", color: "transparent" }, textColor: "#8b95a8", fontSize: 11, attributionLogo: true,
        fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
      grid: { vertLines: { visible: false }, horzLines: { color: "rgba(255,255,255,0.045)" } },
      rightPriceScale: { borderColor: "#232a37", scaleMargins: { top: 0.12, bottom: 0.12 }, autoScale: true },
      timeScale: { borderColor: "#232a37", rightOffset: 4, fixLeftEdge: false, fixRightEdge: false },
      crosshair: { horzLine: { color: "#3a4356", labelBackgroundColor: "#232a37" }, vertLine: { color: "#3a4356", labelBackgroundColor: "#232a37" } },
      localization: { timeFormatter: crossTimeLabel },
    });
    lw.chart.timeScale().applyOptions({ tickMarkFormatter: axisTickMark });
    // Inc 10 (I10-CROSS-01): hide LWC's default axis label boxes; draw two tiny one-line 11px labels instead.
    lw.chart.applyOptions({ crosshair: { horzLine: { labelVisible: false }, vertLine: { labelVisible: false } } });
    const xt = document.createElement("div"), xp = document.createElement("div");
    xt.className = "xh-lab xh-time"; xp.className = "xh-lab xh-price"; xt.hidden = xp.hidden = true;
    $("chart").appendChild(xt); $("chart").appendChild(xp);
    lw.chart.subscribeClick((param) => {
      if (isSingleCreator() || !param || param.time == null) return;
      setDayFromKey(param.time);
    });
    lw.chart.subscribeCrosshairMove((param) => {
      if (!param || !param.point || param.time == null || !lw.candles) { xt.hidden = xp.hidden = true; return; }
      const plotW = lw.chart.timeScale().width();
      const pane = lw.chart.paneSize ? lw.chart.paneSize(0) : { height: $("chart").clientHeight - 26 };
      const price = lw.candles.coordinateToPrice(param.point.y);
      xt.textContent = crossTimeLabel(param.time);
      xt.hidden = false;
      const tw = xt.offsetWidth;
      xt.style.left = Math.max(0, Math.min(plotW - tw, param.point.x - tw / 2)) + "px";
      xt.style.top = (pane.height - xt.offsetHeight - 2) + "px";
      if (price == null || !Number.isFinite(price)) { xp.hidden = true; return; }
      xp.textContent = price.toFixed(2);
      xp.hidden = false;
      xp.style.left = (plotW + 2) + "px";
      xp.style.top = (param.point.y - xp.offsetHeight / 2) + "px";
    });
    const ts = lw.chart.timeScale();
    const redraw = () => requestAnimationFrame(drawOverlays);
    ts.subscribeVisibleLogicalRangeChange(redraw);
    if (typeof ts.subscribeVisibleTimeRangeChange === "function") ts.subscribeVisibleTimeRangeChange(redraw);
    if (typeof ts.subscribeSizeChange === "function") ts.subscribeSizeChange(redraw);
    new ResizeObserver(redraw).observe($("chart"));
    $("chart").addEventListener("pointerup", redraw);
    $("chart").addEventListener("mouseup", redraw);
    $("chart").addEventListener("wheel", redraw, { passive: true });
    startOverlayWatch();
  }
  function mappingKey() {
    if (!lw.chart || !lw.candles || !lw.bars.length) return "empty";
    try {
      const ts = lw.chart.timeScale();
      const ps = lw.chart.priceScale("right");
      const vr = ts.getVisibleLogicalRange();
      const pr = ps && ps.getVisibleRange && ps.getVisibleRange();
      const pane = lw.chart.paneSize ? lw.chart.paneSize(0) : { width: ts.width(), height: 0 };
      const mid = lw.bars[Math.min(lw.bars.length - 1, Math.max(0, Math.round((vr && vr.from) || 0)))];
      const last = lw.bars[lw.bars.length - 1];
      const x = (d) => { const v = ts.timeToCoordinate(d); return v == null ? "n" : v.toFixed(2); };
      const y = (price) => { const v = priceCoord(price); return v == null ? "n" : v.toFixed(2); };
      return [
        pane.width, pane.height, ts.width(), state.tf,
        vr ? vr.from : "", vr ? vr.to : "",
        pr ? pr.from : "", pr ? pr.to : "",
        mid ? x(barTime(mid)) : "", last ? x(barTime(last)) : "",
        mid ? y(mid.high) : "", mid ? y(mid.low) : "", last ? y(last.close) : "",
        state.legend.candles, state.legend.s20, state.legend.s50,
        state.legend.bullish, state.legend.bearish, state.legend.mixed, state.legend.flip,
        state.focus, (lw.chartMarks || []).length,
      ].join("|");
    } catch (e) { return "err:" + String((e && e.message) || e); }
  }
  function startOverlayWatch() {
    if (lw.overlayWatch) return;
    lw.overlayWatch = true;
    const tick = () => {
      if (!lw.overlayWatch) return;
      requestAnimationFrame(tick);
      if (document.hidden) return;
      if (state.tab && state.tab !== "timeline") return;
      const key = mappingKey();
      if (key !== lw.mapKey) {
        lw.mapKey = key;
        drawOverlays();
      }
    };
    requestAnimationFrame(tick);
  }
  function viewSnapshot() {
    if (!lw.chart) return null;
    const ts = lw.chart.timeScale();
    const ps = lw.chart.priceScale("right");
    let auto = true, pr = null;
    try { auto = !!(ps.options() && ps.options().autoScale); } catch (e) {}
    try { pr = ps.getVisibleRange ? ps.getVisibleRange() : null; } catch (e) {}
    return {
      vr: ts.getVisibleLogicalRange(),
      pr: pr && pr.from != null && pr.to != null ? { from: pr.from, to: pr.to } : null,
      auto,
    };
  }
  function restoreView(snap) {
    if (!lw.chart || !snap) return;
    const ts = lw.chart.timeScale();
    if (snap.vr) {
      try { ts.setVisibleLogicalRange({ from: snap.vr.from, to: snap.vr.to }); } catch (e) {}
    }
    if (!snap.auto && snap.pr) {
      try { lw.chart.priceScale("right").setVisibleRange({ from: snap.pr.from, to: snap.pr.to }); } catch (e) {}
    }
  }
  function dropSeries() {
    if (!lw.chart) return;
    for (const k of ["s20", "s50", "candles"]) {
      if (lw[k]) { try { lw.chart.removeSeries(lw[k]); } catch (e) {} lw[k] = null; }
    }
  }
  function scaleIf(layer) {
    return (original) => (state.legend[layer] ? original() : null);
  }
  function attachSeries() {
    if (!lw.chart || typeof LightweightCharts === "undefined") return;
    const L = LightweightCharts;
    const common = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false };
    const solid = L.LineStyle.Solid;
    lw.s50 = lw.chart.addSeries(L.LineSeries, { ...common, color: SMA50, lineWidth: 2, lineStyle: solid, visible: !!state.legend.s50, autoscaleInfoProvider: scaleIf("s50") });
    lw.s20 = lw.chart.addSeries(L.LineSeries, { ...common, color: SMA20, lineWidth: 2, lineStyle: solid, visible: !!state.legend.s20, autoscaleInfoProvider: scaleIf("s20") });
    lw.candles = lw.chart.addSeries(L.CandlestickSeries, {
      upColor: CANDLE.upBody, downColor: CANDLE.downBody,
      borderUpColor: CANDLE.upBorder, borderDownColor: CANDLE.downBorder,
      wickUpColor: CANDLE.upWick, wickDownColor: CANDLE.downWick,
      priceLineVisible: false, lastValueVisible: true,
      visible: !!state.legend.candles,
      autoscaleInfoProvider: scaleIf("candles"),
    });
  }
  function setLegendSeries() {
    if (lw.s20) lw.s20.applyOptions({ visible: !!state.legend.s20 });
    if (lw.s50) lw.s50.applyOptions({ visible: !!state.legend.s50 });
    if (lw.candles) lw.candles.applyOptions({ visible: !!state.legend.candles });
    syncLegendButtons();
  }
  function applyLegendVisibility() {
    // Keep the user's time range and any hand-set price scale (I7-VIEW-01).
    const snap = viewSnapshot();
    setLegendSeries();
    restoreView(snap);
    requestAnimationFrame(() => {
      restoreView(snap);
      lw.mapKey = mappingKey();
      drawOverlays();
    });
  }
  function syncLegendButtons() {
    document.querySelectorAll("#chart-legend .leg-btn").forEach((b) => {
      const on = !!state.legend[b.dataset.layer];
      b.setAttribute("aria-pressed", String(on));
    });
  }

  function smaCaption() {
    const tf = state.tf || "D";
    if (tf === "W") return { s20: ["20W", "20-week average"], s50: ["50W", "50-week average"] };
    if (tf === "M") return { s20: ["20M", "20-month average"], s50: ["50M", "50-month average"] };
    if (tf === "15m") return { s20: ["20", "20-bar average (15m)"], s50: ["50", "50-bar average (15m)"] };
    if (tf === "1h") return { s20: ["20", "20-bar average (1h)"], s50: ["50", "50-bar average (1h)"] };
    return { s20: ["20D", "20-day average"], s50: ["50D", "50-day average"] };
  }
  function updateSmaLabels() {
    const cap = smaCaption();
    ["s20", "s50"].forEach((k) => {
      const btn = document.querySelector('#chart-legend .leg-btn[data-layer="' + k + '"]');
      if (!btn) return;
      const lab = btn.querySelector(".leg-label");
      if (lab) lab.textContent = cap[k][0];
      btn.setAttribute("aria-label", cap[k][1]);
      btn.setAttribute("title", cap[k][1]);
    });
  }
  function syncTfButtons() {
    document.querySelectorAll("#tf-switch [data-tf]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.getAttribute("data-tf") === (state.tf || "D")));
    });
  }
  function setTimeframe(tf) {
    if (!TIMEFRAMES.includes(tf) || tf === state.tf) return;
    state.tf = tf;
    syncTfButtons();
    updateSmaLabels();
    renderFocus();
    writeHash();
  }
  function legendPrototype() {
    const q = new URLSearchParams(location.search).get("legend");
    if (q && /^[abc]$/i.test(q)) return q.toLowerCase();
    const d = (document.documentElement.getAttribute("data-legend") || "").toLowerCase();
    return (d === "a" || d === "b" || d === "c") ? d : "a";
  }
  function applyLegendPrototype() {
    const v = legendPrototype();
    const el = $("chart-legend");
    if (el) {
      el.classList.remove("legend-a", "legend-b", "legend-c");
      el.classList.add("legend-proto", "legend-" + v);
    }
    document.documentElement.setAttribute("data-legend", v);
    document.querySelectorAll(".proto-nav a").forEach((a) => {
      a.setAttribute("aria-current", a.dataset.proto === v ? "true" : "false");
      // Keep the current ticker/tab hash when switching prototypes.
      const href = a.getAttribute("href") || "";
      const file = href.split("#")[0].split("?")[0];
      a.setAttribute("href", file + location.hash);
    });
    updateSmaLabels();
    syncTfButtons();
    return v;
  }
  function bindLegendTip() {
    const tip = $("legend-tip");
    const legend = $("chart-legend");
    if (!tip || !legend) return;
    const hide = () => { tip.hidden = true; };
    const place = (btn) => {
      if (legendPrototype() !== "c") { hide(); return; }
      const label = btn.getAttribute("aria-label") || (btn.querySelector(".leg-label") || {}).textContent || "";
      tip.textContent = label;
      tip.hidden = false;
      const r = btn.getBoundingClientRect();
      const tw = tip.offsetWidth || 0;
      let left = r.left + r.width / 2;
      left = Math.max(tw / 2 + 6, Math.min(left, window.innerWidth - tw / 2 - 6));
      tip.style.left = `${Math.round(left)}px`;
      tip.style.top = `${Math.round(r.bottom)}px`;
    };
    legend.addEventListener("pointerenter", (e) => {
      const btn = e.target.closest && e.target.closest(".leg-btn");
      if (btn) place(btn);
    }, true);
    legend.addEventListener("pointermove", (e) => {
      const btn = e.target.closest && e.target.closest(".leg-btn");
      if (btn && legendPrototype() === "c") place(btn);
    }, true);
    legend.addEventListener("pointerleave", (e) => {
      if (!e.relatedTarget || !legend.contains(e.relatedTarget)) hide();
    });
    legend.addEventListener("focusin", (e) => {
      const btn = e.target.closest && e.target.closest(".leg-btn");
      if (btn) place(btn);
    });
    legend.addEventListener("focusout", hide);
    legend.addEventListener("click", hide);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
  }

  function candleData(bars) {
    const out = [];
    let skipped = 0;
    for (const b of bars) {
      const o = b.open, h = b.high, l = b.low, c = b.close;
      if (![o, h, l, c].every((x) => typeof x === "number" && Number.isFinite(x))) { skipped++; continue; }
      out.push({ time: coordTime(b), open: o, high: h, low: l, close: c });
    }
    if (skipped && !lw.skipLogged) {
      console.info(`Skipped ${skipped} price bar(s) missing open, high or low`);
      lw.skipLogged = true;
    }
    return out;
  }
  function priceCoord(price) {
    return lw.candles ? lw.candles.priceToCoordinate(price) : null;
  }
  function enableAutoScale() {
    if (!lw.chart) return;
    try { lw.chart.priceScale("right").applyOptions({ autoScale: true, scaleMargins: { top: 0.12, bottom: 0.12 } }); } catch (e) {}
    if (lw.candles) { try { lw.candles.priceScale().applyOptions({ autoScale: true }); } catch (e) {} }
  }
  function snapDate(c) {
    const tf = state.tf || "D";
    if (isIntraday(tf)) {
      // First regular-session bar of the call's date, 9:30 ET. Never invent a bar.
      const days = [c.date, c.price_asof_date].filter(Boolean);
      for (const d of days) {
        const i = lw.openIdx[d];
        if (i != null) return barTime(lw.bars[i]);
      }
      return null;
    }
    if (tf === "W" || tf === "M") {
      const d = c.price_asof_date || c.date;
      if (!d) return null;
      const k = tf === "W" ? weekKey(d) : monthKey(d);
      if (k == null) return null;
      // Keep the calendar key as the marker id (data-date); x is later taken from coordTime(bar).
      return (lw.barIdx[k] != null || lw.barIdx[utcDayStart(k)] != null) ? k : null;
    }
    // Daily: the bar on or before the video date (what the creator could see)
    if (c.price_asof_date && lw.barIdx[c.price_asof_date] != null) return c.price_asof_date;
    return null;
  }
  function focusCalls() { return fCalls({ ignoreTicker: true }).filter((c) => c.ticker === state.focus); }

  function renderHead(t, bars) {
    const dailyBars = barsOf(t) || [];
    const headBars = dailyBars.length ? dailyBars : (bars || []);
    const last = headBars.length ? headBars[headBars.length - 1] : null;
    const c5 = chg(headBars);
    const isLive = !!(last && last.live && live.on && live.t === t);
    const dot = isLive ? ` <span class="live-dot" title="Live: updates every 60s during market hours" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 2px rgba(34,197,94,.25);vertical-align:middle;margin-left:4px"></span><span class="live-lbl" style="font-size:11px;color:#22c55e;margin-left:3px">live</span>` : "";
    $("focus-head").innerHTML = t ? `
      <span class="sym">${esc(t)}${isHold(t) ? ' <span class="held">★ held</span>' : ""}</span>
      ${last ? `<span class="px">$${last.close.toLocaleString(undefined, { maximumFractionDigits: 2 })}${dot}</span>
        <span class="${c5 > 0 ? "pos" : "neg"}">${spct(c5)} last 5 sessions</span><span class="dim">${isLive ? "today" : "close"} ${fmtD(last.date)}</span>`
        : `<span class="thin">no price data for this ticker</span>`}` : `<span class="caption">No ticker in the current filters.</span>`;
  }

  /* ---------- Inc 13: live today's bar (regular hours only; fails silently) ---------- */
  const live = { t: null, on: false, timer: null, busy: false };
  function liveSetOn(on) {
    if (live.on === on) return;
    live.on = on;
    if (state.tab === "timeline" && state.focus) renderHead(state.focus, barsFor(state.focus, state.tf || "D"));
  }
  function liveApply(t, res) {
    const daily = barsOf(t);
    if (!daily || !window.LiveBar) return;
    const how = LiveBar.mergeBar(daily, res);
    if (how === "skip") { liveSetOn(false); return; }
    live.on = res.market_state === "REGULAR";
    if (how === "append") { renderFocus(); return; }
    const tf = state.tf || "D";
    if (lw.chart && lw.candles && !isIntraday(tf)) {
      const bars = barsFor(t, tf);
      if (tf !== "D") indexBars(bars);
      const cd = candleData(bars.slice(-1))[0];
      if (cd) lw.candles.update(cd);
      const s20 = smaLine(bars.slice(-20), 20), s50 = smaLine(bars.slice(-50), 50);
      if (s20.length && lw.s20) lw.s20.update(s20[s20.length - 1]);
      if (s50.length && lw.s50) lw.s50.update(s50[s50.length - 1]);
      requestAnimationFrame(drawOverlays);
    }
    renderHead(t, barsFor(t, tf));
  }
  async function liveTick() {
    const t = state.focus;
    if (!window.LiveBar || !t || state.tab !== "timeline" || !LiveBar.shouldPoll(new Date()) || !barsOf(t)) { liveSetOn(false); return; }
    if (live.busy) return;
    live.busy = true;
    try {
      const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const to = ctl ? setTimeout(() => ctl.abort(), 15000) : null;
      const r = await fetch(`./live/${encodeURIComponent(t)}`, { cache: "no-store", signal: ctl ? ctl.signal : undefined });
      if (to) clearTimeout(to);
      const res = r.ok ? await r.json() : null;
      if (state.focus !== t) return;
      if (!res || res.error) { liveSetOn(false); return; }
      liveApply(t, res);
    } catch (e) {
      liveSetOn(false);
    } finally {
      live.busy = false;
    }
  }
  function liveWatch() {
    const t = state.tab === "timeline" ? state.focus : null;
    if (t !== live.t) { live.t = t; live.on = false; if (t) setTimeout(liveTick, 0); }
    if (!live.timer && window.LiveBar) live.timer = setInterval(liveTick, LiveBar.POLL_MS);
  }

  function renderFocus() {
    closeCallPop();
    const t = state.focus;
    const calls = focusCalls();
    const all = allCalls().filter((c) => c.ticker === t && inFilters(c, { ignoreTicker: true, ignoreSent: true }));
    const tf = state.tf || "D";
    if (isIntraday(tf) && t && intraPending(t, tf)) {
      loadIntra(t, tf).then(() => {
        if (state.focus === t && (state.tf || "D") === tf) renderFocus();
      });
    }
    const bars = barsFor(t, tf);
    indexBars(bars);
    if (lw.chart) {
      try { lw.chart.applyOptions({ timeScale: { timeVisible: isIntraday(tf), secondsVisible: false } }); } catch (e) {}
    }
    updateSmaLabels();
    syncTfButtons();
    const sc = scored(calls);
    const creators = uniq(calls.map((c) => c.channel));
    const flips = calls.filter((c) => c.is_flip);
    renderHead(t, bars);
    $("focus-stats").innerHTML = !t ? "" : `
        <div class="fstat" data-s="mentions"><div class="v">${calls.length}</div><div class="l">mentions</div></div>
        <div class="fstat" data-s="host calls" title="Bullish / bearish calls by the channel hosts; guest, unclear and clip rows are not counted"><div class="v"><span class="sent bullish">▲${sc.d.filter((c) => c.sentiment === "bullish").length}</span> / <span class="sent bearish">▼${sc.d.filter((c) => c.sentiment === "bearish").length}</span></div><div class="l">bullish / bearish calls (hosts only)</div></div>
        <div class="fstat" data-s="5d hit${spy() ? " vs SPY" : ""}, hosts (n=${sc.h5.n})" title="Hit rate counts host calls only"><div class="v">${pct(sc.h5.r)}${thinBadge(sc.h5.n)}</div><div class="l">5-session hit rate${spy() ? " vs SPY" : ""}, hosts only (n=${sc.h5.n})</div></div>
        <div class="fstat" data-s="pending"><div class="v">${sc.pending}</div><div class="l">pending, not misses</div></div>
        <div class="fstat" data-s="flips"><div class="v">${flips.length}</div><div class="l">flips</div></div>
        <div class="fstat" data-s="${creators.length === 1 ? "creator" : "creators"}"><div class="v">${creators.length}</div><div class="l">creators</div></div>`;
    $("calls-title").textContent = t ? `${t} calls (${calls.length})` : "Calls";
    const roster = $("calls-creators");
    if (roster) {
      if (!t) { roster.innerHTML = ""; }
      else {
        const onT = (allCalls().length ? allCalls() : state.mentions).filter((c) => c.ticker === t
          && (!state.from || !c.date || c.date >= state.from)
          && (!state.to || !c.date || c.date <= state.to)
          && (!state.holdings || isHold(c.ticker)));
        const names = uniq(onT.map((c) => c.channel));
        roster.innerHTML = names.map((n) => creatorLink(n)).join("");
      }
    }

    ensureChart();
    if (lw.chart) {
      // Always drop and rebuild series so a prior zoom or price-scale drag cannot stick.
      dropSeries();
      attachSeries();
      if (!bars.length) {
        lw.s20.setData([]); lw.s50.setData([]); lw.candles.setData([]);
        lw.chartMarks = [];
        setLegendSeries();
      } else {
        lw.candles.setData(candleData(bars));
        lw.s20.setData(smaLine(bars, 20));
        lw.s50.setData(smaLine(bars, 50));
        setLegendSeries();
        const agg = new Map();
        calls.filter((c) => c.sentiment === "bullish" || c.sentiment === "bearish" || c.sentiment === "mixed").forEach((c) => {
          const d = snapDate(c); if (d == null || d === "") return;
          const k = c.sentiment + "\0" + String(d);
          const rec = agg.get(k) || { date: d, sentiment: c.sentiment, n: 0 };
          rec.n += 1;
          agg.set(k, rec);
        });
        lw.chartMarks = Array.from(agg.values()).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.sentiment < b.sentiment ? -1 : 1));
        const dates = calls.map((c) => snapDate(c)).filter((d) => d != null && d !== "").sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
        const fi = dates.length && dates[0] in lw.barIdx ? lw.barIdx[dates[0]] : Math.max(0, bars.length - 40);
        let fromIdx = Math.max(0, fi - 20);
        // Intraday defaults to a readable recent window; users can zoom out for the full fetch.
        if (isIntraday(tf)) {
          const cap = tf === "15m" ? 26 * 5 : 7 * 20;
          fromIdx = Math.max(fromIdx, Math.max(0, bars.length - cap));
        }
        const ts = lw.chart.timeScale();
        const applyView = () => {
          if (!lw.chart) return;
          enableAutoScale();
          const vr = ts.getVisibleLogicalRange();
          if (!vr) return;
          const x0 = ts.timeToCoordinate(barTime(bars[fromIdx]));
          const minPad = 24;
          if (x0 != null && x0 < minPad) {
            const plotW = ts.width() || 1;
            const barPx = plotW / Math.max(0.001, vr.to - vr.from);
            ts.setVisibleLogicalRange({ from: vr.from - (minPad - Math.max(0, x0)) / barPx, to: vr.to });
          }
        };
        enableAutoScale();
        ts.setVisibleLogicalRange({ from: fromIdx - 0.6, to: bars.length - 1 + 0.2 });
        requestAnimationFrame(() => { applyView(); requestAnimationFrame(() => { applyView(); drawOverlays(); }); });
      }
    }
    const miss = calls.filter((c) => !c.has_price).length;
    const waitingIntra = isIntraday(tf) && t && intraPending(t, tf);
    const noFromCreator = t && !isAllCreators() && !isNoneCreators() && calls.length === 0
      && allCalls().some((c) => c.ticker === t && inFilters(c, { ignoreTicker: true, ignoreCreator: true }));
    const noMatch = t && calls.length === 0 && !isNoneCreators() && !noFromCreator;
    const noPx = !bars.length && !waitingIntra
      ? (isIntraday(tf)
        ? `${tf} prices aren't available for ${t || "this ticker"} yet.`
        : `No daily prices for ${t || "this ticker"} (feed has none), so no chart or returns. Calls are still listed.`)
      : "";
    let hist = "";
    if (isIntraday(tf) && bars.length && calls.length) {
      const first = bars[0] && bars[0].date;
      const hidden = first && calls.some((c) => {
        const d = c.price_asof_date || c.date;
        return d && d < first;
      });
      if (hidden) {
        hist = tf === "15m"
          ? "15m history covers the last 60 days; older calls are hidden on this timeframe."
          : "1h history covers the last 2 years; older calls are hidden on this timeframe.";
      }
    }
    const emptyEl = $("chart-empty");
    if (emptyEl) { emptyEl.textContent = noPx || (waitingIntra ? `Loading ${tf} prices…` : ""); emptyEl.hidden = !emptyEl.textContent; }
    $("chart-note").textContent = isNoneCreators() ? "No creators selected"
      : noPx ? ""
      : noFromCreator ? `No calls from the selected creators on ${t} in this range.`
      : noMatch ? `No calls on ${t} match the current filters in this range.`
      : hist ? hist
      : miss ? `${miss} call(s) have no price data and are not plotted.` : "";
    renderCallsTable(calls);
    renderBlurbPanel(true);
    requestAnimationFrame(drawOverlays);
    liveWatch();
  }

  function xOf(date, plotW, range) {
    if (lw.bars.length && lw.chart) {
      let d = date;
      if (lw.barIdx[d] != null) d = coordTime(lw.bars[lw.barIdx[d]]);
      else if (lw.openIdx && lw.openIdx[d] != null) d = coordTime(lw.bars[lw.openIdx[d]]);
      if (lw.barIdx[d] == null && typeof date === "string") {
        const prior = lw.bars.filter((b) => (b.date || "") <= date);
        if (!prior.length) return null;
        d = barTime(prior[prior.length - 1]);
      }
      if (lw.barIdx[d] == null) return null;
      return lw.chart.timeScale().timeToCoordinate(d);
    }
    if (!range) return null;
    const a = Date.parse(range[0]), b = Date.parse(range[1]);
    return b > a ? 30 + (Date.parse(date) - a) / (b - a) * (plotW - 60) : plotW / 2;
  }

  function laneTipText(c) {
    const bits = [c.channel, fmtD(c.date), c.sentiment];
    if (c.is_flip && c.flip_tag) bits.push(TAG_LABEL[c.flip_tag] || c.flip_tag);
    if (!SPK.isHost(c)) bits.push(SPK.kind(c) === "guest" && c.guest_name ? `guest: ${c.guest_name}` : SPK.kind(c));
    return bits.filter(Boolean).join(" · ");
  }
  function axisTickLabel(b) {
    const tf = state.tf || "D";
    if (isIntraday(tf)) {
      const et = b.et || "";
      const hm = et.slice(11, 16);
      const day = et.slice(0, 10) || b.date;
      return hm === "09:30" || !hm ? fmtD(day) : hm;
    }
    if (!b.date) return "";
    const mon = MON[+b.date.slice(5, 7) - 1];
    const day = +b.date.slice(8, 10);
    if (tf === "M") return `${mon} ${b.date.slice(0, 4)}`;
    if (tf === "W") return `${mon} ${day}`;
    return day === 1 ? mon : `${mon} ${day}`;
  }
  function stripAxisTicks() {
    if (!lw.chart || !lw.bars.length) return [];
    const ts = lw.chart.timeScale();
    const vr = ts.getVisibleRange();
    if (!vr) return [];
    const vis = lw.bars.filter((b) => {
      const t = asUnix(coordTime(b)), a = asUnix(vr.from), z = asUnix(vr.to);
      return t != null && a != null && z != null && t >= a && t <= z;
    });
    if (!vis.length) return [];
    const xOfBar = (b) => ts.timeToCoordinate(coordTime(b));
    const x0 = xOfBar(vis[0]), x1 = xOfBar(vis[vis.length - 1]);
    if (x0 == null || x1 == null) return [];
    const minPx = 64;
    const maxN = Math.max(2, Math.floor(Math.abs(x1 - x0) / minPx) + 1);
    const n = Math.min(vis.length, maxN);
    const idxs = [];
    if (n <= 1) idxs.push(0);
    else {
      for (let k = 0; k < n; k++) idxs.push(Math.round(k * (vis.length - 1) / (n - 1)));
    }
    const seen = new Set();
    const ticks = [];
    idxs.forEach((i) => {
      if (seen.has(i)) return; seen.add(i);
      const b = vis[i];
      const x = xOfBar(b);
      if (x == null) return;
      ticks.push({ date: b.date || String(barTime(b)), x, label: axisTickLabel(b) });
    });
    return ticks;
  }
  function axisLabelAnchor(x, plotW) {
    if (x < 18) return { anchor: "start", x: Math.max(0, x) };
    if (x > plotW - 18) return { anchor: "end", x: Math.min(plotW, x) };
    return { anchor: "middle", x };
  }
  function arrowPath(up, h) {
    const w = h * 0.72, stem = h * 0.28, head = h * 0.55;
    if (up) return `M 0 ${-h} L ${-w} ${-h + head} L ${-stem} ${-h + head} L ${-stem} ${0} L ${stem} ${0} L ${stem} ${-h + head} L ${w} ${-h + head} Z`;
    return `M 0 ${h} L ${-w} ${h - head} L ${-stem} ${h - head} L ${-stem} ${0} L ${stem} ${0} L ${stem} ${h - head} L ${w} ${h - head} Z`;
  }
  function diamondPath(h) {
    const s = h / 2;
    return `M 0 ${-s} L ${s} 0 L 0 ${s} L ${-s} 0 Z`;
  }
  function drawOverlays() {
    const svg = $("chart-overlay"), lanes = $("lanes-svg"), axisSvg = $("lane-axis-svg");
    const clearAxis = () => { if (axisSvg) { axisSvg.innerHTML = ""; axisSvg.removeAttribute("width"); } };
    if (!state.focus) { svg.innerHTML = ""; lanes.innerHTML = ""; clearAxis(); hideLaneTip(); return; }
    const calls = focusCalls();
    const plotW = lw.chart ? lw.chart.timeScale().width() : $("lanes").clientWidth;
    const chartW = $("chart") ? $("chart").clientWidth : plotW;
    let overlay = "";
    const markH = 12 * MARK_SCALE;
    const ringR = 9 * MARK_SCALE;
    if (lw.chart && lw.bars.length && lw.candles) {
      const ts = lw.chart.timeScale();
      const GAP = 6, STACK = 3, labPx = 8;
      const pane = (lw.chart.paneSize ? lw.chart.paneSize(0) : null) || { width: plotW, height: ($("chart") && $("chart").clientHeight) || 0 };
      const paneH = pane.height || 0;
      overlay += `<defs><clipPath id="plot-clip"><rect x="0" y="0" width="${plotW}" height="${paneH}"></rect></clipPath></defs>`;
      overlay += `<g clip-path="url(#plot-clip)">`;
      const vr = ts.getVisibleLogicalRange();
      const barW = (vr && Number.isFinite(vr.to - vr.from) && (vr.to - vr.from) !== 0)
        ? Math.abs((ts.width() || plotW) / (vr.to - vr.from)) : 6;
      const visBars = new Set();
      (lw.chartMarks || []).forEach((m) => { if (state.legend[m.sentiment]) visBars.add(m.date); });
      visBars.forEach((date) => {
        const i = lw.barIdx[date]; if (i == null) return;
        const b = lw.bars[i];
        const x = ts.timeToCoordinate(coordTime(b));
        const hy = priceCoord(b.high), ly = priceCoord(b.low), oy = priceCoord(b.open), cy = priceCoord(b.close);
        if (x == null || hy == null || ly == null) return;
        const top = Math.min(hy, ly), h = Math.abs(ly - hy) || 1;
        overlay += `<rect class="chart-candle-box" data-date="${esc(date)}" x="${x - barW / 2}" y="${top}" width="${barW}" height="${h}" fill="none" pointer-events="none"/>`;
        if (oy != null && cy != null) {
          const bt = Math.min(oy, cy), bh = Math.abs(cy - oy) || 1;
          const bodyW = Math.max(1, barW * 0.7);
          overlay += `<rect class="chart-candle-body" data-date="${esc(date)}" x="${x - bodyW / 2}" y="${bt}" width="${bodyW}" height="${bh}" fill="none" pointer-events="none"/>`;
        }
      });
      const byDate = new Map();
      (lw.chartMarks || []).forEach((m) => {
        if (!state.legend[m.sentiment]) return;
        if (!byDate.has(m.date)) byDate.set(m.date, {});
        byDate.get(m.date)[m.sentiment] = m;
      });
      // Hit area: a rect centred on the icon, one stack slot tall (no overlap with stacked neighbours),
      // grown toward free space up to 20px, and no wider than the bar spacing so neighbours don't overlap.
      const SLOT = markH + STACK, HIT = 20;
      // Each side reaches at most halfway to the nearest other marked bar (minus 0.5px), capped at 10px.
      const markXs = Array.from(byDate.keys()).map((d) => { const i = lw.barIdx[d]; return i == null ? null : ts.timeToCoordinate(coordTime(lw.bars[i])); })
        .filter((v) => v != null).sort((a, b) => a - b);
      const hitSides = (x) => {
        let l = HIT / 2, r = HIT / 2;
        for (const o of markXs) {
          const d = Math.abs(o - x); if (d < 0.5) continue;
          const half = Math.max(1, d / 2 - 0.5);
          if (o < x) l = Math.min(l, half); else r = Math.min(r, half);
        }
        return { l, r };
      };
      const addMark = (m, x, wickY, originY, tipLocalY, path, hit, labelY) => {
        const sides = hitSides(x);
        const tipY = originY + tipLocalY;
        const gap = Math.abs(tipY - wickY);
        const label = m.n > 1 ? `${GLYPH[m.sentiment]}${m.n}` : "";
        const outline = (m.sentiment === "bearish") ? ` stroke="${BEAR_OUTLINE}" stroke-width="1"` : "";
        overlay += `<g class="chart-mark" tabindex="0" role="button" data-kind="${esc(m.sentiment)}" data-date="${esc(m.date)}" data-n="${m.n}" data-gap="${gap.toFixed(2)}" data-bar-x="${x}" data-wick-y="${wickY}" data-tip-y="${tipY}" transform="translate(${x},${originY})">`;
        const hitH = Math.min(20, hit.bottom - hit.top), iconCy = m.sentiment === "bullish" ? -markH / 2 : m.sentiment === "bearish" ? markH / 2 : 0, hitY = Math.min(Math.max(iconCy - hitH / 2, hit.top), hit.bottom - hitH);
        overlay += `<rect class="chart-mark-hit" x="${-sides.l}" y="${hitY}" width="${sides.l + sides.r}" height="${hitH}" fill="transparent"/>`;
        const fill = COL[m.sentiment];
        const style = `fill:${fill}` + (m.sentiment === "bearish" ? `;stroke:${BEAR_OUTLINE}` : "");
        const selCy = m.sentiment === "bullish" ? -markH / 2 : m.sentiment === "bearish" ? markH / 2 : 0;
        overlay += `<rect class="chart-mark-sel" x="-7" y="${selCy - 6}" width="14" height="12" rx="3"/>`;
        overlay += `<path class="chart-mark-shape" d="${path}" fill="${fill}" style="${style}"${outline}></path>`;
        if (label) overlay += `<text x="0" y="${labelY}" text-anchor="middle" font-size="8" fill="${COL[m.sentiment]}"${outline}>${esc(label)}</text>`;
        overlay += `</g>`;
        overlay += `<line class="chart-mark-tip" data-kind="${esc(m.sentiment)}" data-date="${esc(m.date)}" x1="${x}" x2="${x}" y1="${tipY}" y2="${tipY}"/>`;
        overlay += `<line class="chart-wick-end" data-kind="${esc(m.sentiment)}" data-date="${esc(m.date)}" x1="${x}" x2="${x}" y1="${wickY}" y2="${wickY}"/>`;
        return gap;
      };
      byDate.forEach((kinds, date) => {
        const i = lw.barIdx[date]; if (i == null) return;
        const b = lw.bars[i];
        const x = ts.timeToCoordinate(coordTime(b));
        if (x == null || x < -8 || x > plotW + 8) return;
        const lowY = priceCoord(b.low);
        // All call markers sit under the low: bullish, then bearish, then mixed.
        // Nearest near-edge is 6px below the wick; each next marker is 3px below the one above.
        let below = (lowY != null) ? lowY + GAP : null;
        const order = ["bullish", "bearish", "mixed"].filter((k) => kinds[k]);
        const extra = Math.max(0, HIT - SLOT);
        const stackBelow = (kind, path, nearLocal, farLocal, labelLocal) => {
          if (!kinds[kind] || below == null) return;
          const m = kinds[kind];
          const originY = below - nearLocal;
          const first = order[0] === kind, last = order[order.length - 1] === kind;
          const cy = (nearLocal + farLocal) / 2;
          const up = first ? (last ? extra / 2 : extra) : 0;
          const down = last ? (first ? extra / 2 : extra) + (m.n > 1 ? Math.max(0, labelLocal - farLocal) : 0) : (m.n > 1 ? Math.max(0, labelLocal - farLocal) : 0);
          const hit = { top: cy - SLOT / 2 - up, bottom: cy + SLOT / 2 + down };
          addMark(m, x, lowY, originY, nearLocal, path, hit, labelLocal);
          const farY = originY + farLocal;
          const labY = m.n > 1 ? (originY + labelLocal) : farY;
          below = Math.max(farY, labY) + STACK;
        };
        stackBelow("bullish", arrowPath(true, markH), -markH, 0, 9);
        stackBelow("bearish", arrowPath(false, markH), 0, markH, markH + 9);
        const s = markH / 2;
        stackBelow("mixed", diamondPath(markH), -s, s, s + 8);
      });
      if (!isSingleCreator() && dayState.key != null && dayState.ticker === state.focus && dayState.tf === (state.tf || "D")) {
        lw.bars.forEach((b) => {
          if (isIntraday(dayState.tf) ? b.date !== dayState.date : String(barTime(b)) !== dayState.key) return;
          const x = ts.timeToCoordinate(coordTime(b)); if (x == null) return;
          overlay += `<rect class="day-pick" x="${x - Math.max(2, barW / 2)}" y="0" width="${Math.max(4, barW)}" height="${paneH}" fill="rgba(122,162,255,.12)" pointer-events="none"/>`;
        });
      }
      if (state.legend.flip) {
        const seen = new Set();
        calls.filter((c) => c.is_flip).forEach((c) => {
          const d = snapDate(c); if (!d || seen.has(d)) return; seen.add(d);
          const i = lw.barIdx[d]; if (i == null) return;
          const x = ts.timeToCoordinate(coordTime(lw.bars[i]));
          const y = priceCoord(lw.bars[i].close);
          if (x == null || y == null || x < 0 || x > plotW) return;
          overlay += `<g class="chart-flip-ring" tabindex="0" role="button" data-kind="flip" data-date="${esc(d)}" transform="translate(${x},${y})">`;
          overlay += `<circle r="11" fill="transparent"/>`;
          overlay += `<circle r="${ringR}" fill="none" stroke="${FLIP}" stroke-width="1.2"/>`;
          overlay += `</g>`;
        });
      }
      overlay += `</g>`;
    }
    svg.innerHTML = overlay;
    const byCh = new Map();
    calls.slice().sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.i - b.i).forEach((c) => {
      if (!c.date) return;
      if (!byCh.has(c.channel)) byCh.set(c.channel, []);
      byCh.get(c.channel).push(c);
    });
    const chans = Array.from(byCh.keys()).sort((a, b) => byCh.get(b).length - byCh.get(a).length || a.localeCompare(b));
    const sparse = calls.length <= 3;
    const rowH = sparse ? 44 : 40;
    const top = 6;
    const ds = calls.map((c) => c.date).filter(Boolean).sort();
    const range = ds.length ? [ds[0], ds[ds.length - 1]] : null;
    let out = "";
    chans.forEach((ch, r) => {
      const y = top + r * rowH + (sparse ? 18 : 22);
      out += `<text x="2" y="${y - 12}" fill="#8b95a8" font-size="11">${esc(ch)} <tspan fill="#5f6a7d">(${byCh.get(ch).length})</tspan></text>`;
      out += `<line class="lane-base" x1="0" x2="${plotW}" y1="${y}" y2="${y}" stroke="${sparse ? "#455266" : "#2a3344"}" stroke-width="1"/>`;
      const pts = byCh.get(ch).map((c) => ({ c, x: xOf(snapDate(c) ?? c.date, plotW, range) })).filter((p) => p.x != null);
      pts.forEach((p, k) => {
        if (k + 1 >= pts.length) return;
        const x0 = Math.max(0, Math.min(plotW, p.x)), x1 = Math.max(0, Math.min(plotW, pts[k + 1].x));
        if (x1 > x0) out += `<line x1="${x0}" x2="${x1}" y1="${y}" y2="${y}" stroke="${COL[p.c.sentiment] || COL.unknown}" stroke-width="3" stroke-opacity="0.55"/>`;
      });
      pts.forEach((p) => {
        if (p.x < -8 || p.x > plotW + 8) return;
        const s = p.c.sentiment;
        const tip = laneTipText(p.c);
        out += `<g class="lane-mark" tabindex="0" role="img" data-tip="${esc(tip)}" transform="translate(${p.x},${y})">`;
        out += `<circle r="11" fill="transparent"/>`;
        const outline = (s === "bearish") ? ` stroke="${BEAR_OUTLINE}" stroke-width="1" paint-order="stroke fill"` : "";
        out += `<text text-anchor="middle" dominant-baseline="central" font-size="16" fill="${COL[s] || COL.unknown}"${outline}>${GLYPH[s] || "·"}</text>`;
        if (p.c.is_flip) out += `<circle r="10" fill="none" stroke="${FLIP}" stroke-width="1.6"/>`;
        out += `</g>`;
        if (sparse) {
          const lab = fmtD(p.c.date);
          const a = axisLabelAnchor(p.x, plotW);
          out += `<text class="lane-date" x="${a.x}" y="${y + 18}" text-anchor="${a.anchor}" font-size="10" fill="#8b95a8">${esc(lab)}</text>`;
        }
      });
    });
    const contentBottom = top + Math.max(chans.length, 1) * rowH + (sparse ? 6 : 2);
    lanes.setAttribute("width", String(chartW));
    lanes.setAttribute("height", String(contentBottom));
    lanes.setAttribute("viewBox", `0 0 ${chartW} ${contentBottom}`);
    lanes.style.width = chartW + "px";
    lanes.style.height = contentBottom + "px";
    lanes.innerHTML = out || `<text x="4" y="20" fill="#5f6a7d" font-size="12">${emptyCreatorMsg() || "No calls in view."}</text>`;

    const ticks = stripAxisTicks();
    const approxW = (label) => label.length * 6.4 + 6;
    const layoutTick = (t) => {
      const w = approxW(t.label);
      let anchor = "middle", lx = t.x, left = t.x - w / 2, right = t.x + w / 2;
      if (left < 1) { anchor = "start"; lx = Math.max(0, t.x); left = lx; right = lx + w; }
      else if (right > plotW - 1) { anchor = "end"; lx = Math.min(plotW, t.x); right = lx; left = lx - w; }
      return { ...t, anchor, lx, left, right, w };
    };
    const visTicks = ticks.filter((t) => t.x >= 0 && t.x <= plotW).map(layoutTick);
    const chosen = visTicks.slice();
    const axisH = 28;
    let axisOut = `<line x1="0" x2="${plotW}" y1="10" y2="10" stroke="#2d3545"/>`;
    chosen.forEach((t) => {
      axisOut += `<line class="strip-tick-line" data-date="${esc(t.date)}" data-x="${t.x}" x1="${t.x}" x2="${t.x}" y1="10" y2="16" stroke="#5f6a7d"/>`;
      axisOut += `<text class="strip-tick" data-date="${esc(t.date)}" x="${t.lx}" y="26" text-anchor="${t.anchor}" font-size="11" fill="#8b95a8">${esc(t.label)}</text>`;
      // Invisible alignment mark on the chart overlay at the same date-to-x mapping.
      overlay += `<line class="chart-date-x" data-date="${esc(t.date)}" x1="${t.x}" x2="${t.x}" y1="0" y2="0"/>`;
    });
    svg.innerHTML = overlay;
    stampOverlayView(svg);
    markSelectedMarker();
    reanchorCallPop();
    lw.mapKey = mappingKey();
    if (axisSvg) {
      axisSvg.setAttribute("width", String(chartW));
      axisSvg.setAttribute("height", String(axisH));
      axisSvg.setAttribute("viewBox", `0 0 ${chartW} ${axisH}`);
      axisSvg.style.width = chartW + "px";
      axisSvg.style.height = axisH + "px";
      axisSvg.innerHTML = axisOut;
    }
  }
  function stampOverlayView(svg) {
    if (!svg || !lw.chart) return;
    try {
      const snap = viewSnapshot();
      if (snap && snap.vr) {
        svg.setAttribute("data-logical-from", String(snap.vr.from));
        svg.setAttribute("data-logical-to", String(snap.vr.to));
      }
      if (snap && snap.pr) {
        svg.setAttribute("data-price-from", String(snap.pr.from));
        svg.setAttribute("data-price-to", String(snap.pr.to));
      } else {
        svg.removeAttribute("data-price-from");
        svg.removeAttribute("data-price-to");
      }
      if (snap) svg.setAttribute("data-autoscale", String(!!snap.auto));
    } catch (e) {}
  }
  function reanchorCallPop() {
    if (!popState || !popState.key) return;
    const pop = $("call-pop");
    if (!pop || pop.hidden) return;
    const parts = popState.key.split("|");
    const kind = parts[0], date = parts.slice(1).join("|");
    const el = document.querySelector(kind === "flip"
      ? `.chart-flip-ring[data-date="${CSS.escape(date)}"]`
      : `.chart-mark[data-kind="${CSS.escape(kind)}"][data-date="${CSS.escape(date)}"]`);
    if (el) placeCallPop(el);
    else closeCallPop();
  }
  function hideLaneTip() {
    const tip = $("lane-tip");
    if (tip) { tip.hidden = true; tip.textContent = ""; }
  }
  function showLaneTip(el, ev) {
    const tip = $("lane-tip");
    if (!tip || !el || !el.dataset.tip) return;
    tip.textContent = el.dataset.tip;
    tip.hidden = false;
    tip.style.left = "0px"; tip.style.top = "0px";
    const er = el.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = er.left + er.width / 2 - tw / 2;
    left = Math.min(Math.max(8, left), Math.max(8, window.innerWidth - tw - 8));
    let top = er.top - th - 8;
    if (top < 8) top = er.bottom + 8;
    tip.style.left = left + "px";
    tip.style.top = top + "px";
  }
  function bindLaneTips() {
    const host = $("lanes");
    if (!host || host.dataset.tipBound) return;
    host.dataset.tipBound = "1";
    const markFrom = (e) => e.target.closest && e.target.closest(".lane-mark");
    host.addEventListener("pointerover", (e) => { const m = markFrom(e); if (m) showLaneTip(m, e); });
    host.addEventListener("pointerout", (e) => { if (!host.contains(e.relatedTarget)) hideLaneTip(); const m = markFrom(e); if (m && !m.contains(e.relatedTarget)) hideLaneTip(); });
    host.addEventListener("click", (e) => { const m = markFrom(e); if (m) { e.preventDefault(); showLaneTip(m, e); } else hideLaneTip(); });
    host.addEventListener("focusin", (e) => { const m = markFrom(e); if (m) showLaneTip(m, e); });
    host.addEventListener("focusout", (e) => { if (!host.contains(e.relatedTarget)) hideLaneTip(); });
  }
  function updateCallsScrollCue() {
    const sc = $("calls-scroll"), wrap = $("calls-scroll-wrap"), cue = $("calls-scroll-cue");
    if (!sc || !wrap) return;
    const overflow = sc.scrollWidth - sc.clientWidth > 2;
    const remain = sc.scrollWidth - sc.clientWidth - sc.scrollLeft;
    const more = overflow && remain > 2;
    wrap.classList.toggle("more-right", more);
    if (cue) cue.hidden = !more;
  }


  function renderCallsTable(calls) {
    const rows = calls.slice().sort((a, b) => (b.date || "").localeCompare(a.date || "") || b.i - a.i);
    $("calls-body").innerHTML = rows.map((c) => `
      <tr class="${isHold(c.ticker) ? "holding" : ""}">
        <td>${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noreferrer" title="watch the video at this moment">${fmtD(c.date)}</a>` : fmtD(c.date)}</td>
        <td class="ch" title="${esc(c.channel)}: ${esc(c.summary)}">${creatorLink(c.channel)}</td>
        <td>${sentBadge(c.sentiment, c.is_flip ? c.flip_tag : null)}${SPK.tagHtml(c)}</td>
        <td class="r">${retCell(spy() ? c.ex_1d : c.ret_1d, c.has_price && c.pending_1d)}</td>
        <td class="r">${retCell(spy() ? c.ex_5d : c.ret_5d, c.has_price && c.pending_5d, hitGlyph(c, spy() ? "hit_5d_spy" : "hit_5d", "pending_5d"))}</td>
        <td class="r">${retCell(c.ret_td, c.has_price && c.pending_td)}</td>
        <td class="r">${retCell(c.ex_td, c.has_price && c.pending_td)}</td>
        <td>${maBadge(c)}</td>
      </tr>`).join("") || `<tr><td colspan="8" class="dim">${emptyCreatorMsg() || "No calls match these filters."}</td></tr>`;
    requestAnimationFrame(updateCallsScrollCue);
  }

  function renderTimeline() { renderList(); renderFocus(); }

  /* ---------- Chart.js shared ---------- */
  function destroy(name) { if (charts[name]) { charts[name].destroy(); delete charts[name]; } }
  const axis = (extra = {}) => Object.assign({ ticks: { color: "#8b95a8", font: { size: 11 } }, grid: { color: "rgba(255,255,255,0.04)" }, border: { color: "#232a37" } }, extra);
  const tip = { backgroundColor: "#181d27", titleColor: "#e7ecf3", bodyColor: "#e7ecf3", borderColor: "#2d3545", borderWidth: 1 };
  function baseOpts() {
    return { responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { labels: { boxWidth: 10, boxHeight: 10, color: "#8b95a8", font: { size: 11 } } }, tooltip: { ...tip } },
      scales: { x: axis(), y: axis() } };
  }

  /* ---------- Creators (Inc 12: creator profile page, js/creators-12.js) ---------- */
  function renderCreators() {
    if (window.CreatorsPage) window.CreatorsPage.render({ mentions: state.mentions, creators: state.creators, from: state.from, to: state.to });
  }

  function cmp(a, b, key, dir) {
    const va = a[key], vb = b[key];
    if (va == null && vb == null) return 0; if (va == null) return 1; if (vb == null) return -1;
    if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir;
    if (typeof va === "boolean") return ((va ? 1 : 0) - (vb ? 1 : 0)) * dir;
    return String(va).localeCompare(String(vb)) * dir;
  }

  /* ---------- Flips ---------- */
  const FLIP_RULE = "A flip is tagged ahead, after, no follow-through, or pending, judged over 5 sessions, with any size of move counting, on raw price moves (not vs SPY).";
  function flipDefText(short) {
    const f = (state.scores && state.scores.flip_config) || {};
    const N = f.forward_sessions ?? 5, P = f.prior_sessions ?? 5;
    if (short) return `Ahead = moved the new way in the ${N} sessions after; after = it had already moved that way in the ${P} sessions before and then didn’t follow through.`;
    return FLIP_RULE;
  }
  function renderFlips() {
    $("flip-def").textContent = flipDefText(false);
    if (!state.scores) { $("flip-body").innerHTML = `<tr><td colspan="10">Run ./scripts/run_all.sh to build flips.</td></tr>`; return; }
    const f = state.scores.flip_config || {};
    $("th-prior").textContent = `${f.prior_sessions ?? 5} sessions before`;
    $("th-fwd").textContent = `${f.forward_sessions ?? 5} sessions after`;
    const flips = (state.scores.flips || []).filter((x) => inFilters({ date: x.date, channel: x.channel, ticker: x.ticker, sentiment: x.to }));
    const cnt = (t) => flips.filter((x) => x.tag === t).length;
    const n5 = flips.filter((x) => x.hit_5d != null), n1 = flips.filter((x) => x.hit_1d != null);
    const h5 = n5.filter((x) => x.hit_5d).length, h1 = n1.filter((x) => x.hit_1d).length;
    $("flip-kpis").innerHTML = [
      ["Flips in view", String(flips.length), `${(state.scores.flips || []).length} in the full file`, 99],
      ["Ahead of move", String(cnt("ahead")), "moved the new way after", 99],
      ["After the move", String(cnt("after")), "had already moved; no follow-through", 99],
      ["No follow-through", String(cnt("no_follow_through")), "didn’t move the new way either side", 99],
      ["Pending", String(cnt("pending")), "not enough sessions yet", 99],
      ["No price data", String(cnt("no_price")), "no daily prices to judge the flip", 99],
      ["Flip hit rate, next session / 5 sessions", `${n1.length ? pct(h1 / n1.length) : "—"} / ${n5.length ? pct(h5 / n5.length) : "—"}`, `n=${n1.length} / n=${n5.length}`, n5.length],
    ].map(([l, v, h, n]) => `<div class="panel"><p class="label">${l}</p><p class="value">${v}</p><p class="hint">${h}${n < THIN ? ' · <span class="thin">too few to trust</span>' : ""}</p></div>`).join("");
    $("flip-count").textContent = `${flips.length} flips`;
    const rows = flips.slice().sort((a, b) => b.date.localeCompare(a.date));
    const signed = (m, to) => m == null ? `<span class="dim">—</span>` : retCell(m, false);
    $("flip-body").innerHTML = rows.map((x) => `<tr class="${isHold(x.ticker) ? "holding" : ""}">
      <td>${esc(x.date)}</td><td>${creatorLink(x.channel)}</td><td class="click" data-focus="${esc(x.ticker)}">${tickerCell(x.ticker)}</td>
      <td>${sentBadge(x.from)} → ${sentBadge(x.to)}</td><td>${esc(x.prev_date || "—")}</td>
      <td class="r">${signed(x.prior_move, x.to)}</td><td class="r">${x.tag === "pending" ? '<span class="pending">pending</span>' : signed(x.fwd_move, x.to)}</td>
      <td><span class="tag ${esc(x.tag || "pending")}">${esc(TAG_LABEL[x.tag] || "—")}</span></td>
      <td>${hitCell(x.hit_1d, x.hit_1d == null)} / ${hitCell(x.hit_5d, x.hit_5d == null)}</td><td>${link(x.url)}</td></tr>`).join("") || `<tr><td colspan="10" class="dim">${emptyCreatorMsg() || "No flips match these filters."}</td></tr>`;
  }

  /* ---------- Mentions ---------- */
  function stacked(rows, key, limit) {
    const m = new Map();
    rows.forEach((r) => { const k = r[key] || "—"; if (!m.has(k)) m.set(k, { total: 0, by: {} }); const x = m.get(k); x.total++; x.by[r.sentiment] = (x.by[r.sentiment] || 0) + 1; });
    let labels = Array.from(m.keys()).sort((a, b) => m.get(b).total - m.get(a).total || a.localeCompare(b));
    if (limit) labels = labels.slice(0, limit);
    return { labels, datasets: SENT.filter((s) => labels.some((l) => m.get(l).by[s])).map((s) => ({ label: `${GLYPH[s]} ${s[0].toUpperCase()}${s.slice(1)}`, data: labels.map((l) => m.get(l).by[s] || 0), backgroundColor: COL[s], borderWidth: 0 })) };
  }
  function hbar(id, name, data, onPick) {
    destroy(name);
    charts[name] = new Chart($(id), { type: "bar", data, options: Object.assign(baseOpts(), {
      indexAxis: "y",
      scales: { x: axis({ stacked: true, ticks: { color: "#8b95a8", precision: 0 } }), y: axis({ stacked: true, grid: { display: false }, ticks: { color: "#e7ecf3", font: { size: 11, weight: "600" } } }) },
      onClick: (e, els) => { if (els.length) onPick(data.labels[els[0].index], (e && e.native) || e); },
    }) });
  }
  function days(a, b) { const out = []; if (!a || !b) return out; for (let d = new Date(a + "T00:00:00"); d <= new Date(b + "T00:00:00"); d.setDate(d.getDate() + 1)) out.push(d.toISOString().slice(0, 10)); return out; }
  function renderMentions() {
    const rows = state.mentions.filter((r) => inFilters(r));
    const tk = stacked(rows, "ticker", 15);
    $("cap-tickers").textContent = tk.labels.length ? `Top ${tk.labels.length} tickers by mentions, split by sentiment. Click a bar to filter.` : "No mentions in the current filters";
    hbar("chart-tickers", "tickers", tk, (l) => { state.ticker = l; $("ticker").value = l; renderActive(); });
    hbar("chart-channels", "channels", stacked(rows, "channel"), (l, ev) => { clickCreator(l, !!(ev && (ev.ctrlKey || ev.metaKey))); });
    const ds = days(state.from || state.minDate, state.to || state.maxDate);
    destroy("time");
    charts.time = new Chart($("chart-time"), { type: "bar", data: { labels: ds, datasets: SENT.filter((s) => rows.some((r) => r.sentiment === s)).map((s) => ({
      label: `${GLYPH[s]} ${s[0].toUpperCase()}${s.slice(1)}`, data: ds.map((d) => rows.filter((r) => r.date === d && r.sentiment === s).length), backgroundColor: COL[s], borderWidth: 0 })) },
      options: Object.assign(baseOpts(), { scales: { x: axis({ stacked: true, grid: { display: false }, ticks: { color: "#8b95a8", font: { size: 10 }, maxRotation: 60, autoSkip: true } }), y: axis({ stacked: true, beginAtZero: true, ticks: { color: "#8b95a8", precision: 0 } }) } }) });
    const { key, dir } = state.sort;
    const sorted = rows.slice().sort((a, b) => cmp(a, b, key, dir) || cmp(a, b, "ticker", 1) || a.i - b.i);
    $("table-count").textContent = `${rows.length} of ${state.mentions.length} mentions`;
    document.querySelectorAll("th[data-sort]").forEach((th) => th.classList.toggle("sorted", th.dataset.sort === key));
    $("mentions-body").innerHTML = sorted.map((r) => `<tr class="${isHold(r.ticker) ? "holding" : ""}"><td>${esc(r.date || "—")}</td><td>${creatorLink(r.channel)}</td>
      <td class="click" data-focus="${esc(r.ticker)}">${tickerCell(r.ticker)}</td><td>${sentBadge(r.sentiment)}</td><td class="pt">${esc(r.price_talk || "—")}</td>
      <td class="sum">${esc(r.summary || "—")}</td><td>${link(r.url)}</td></tr>`).join("") || `<tr><td colspan="7" class="dim">${emptyCreatorMsg() || "No mentions match these filters."}</td></tr>`;
  }

  /* ---------- Reaction ---------- */
  function renderReaction() {
    const k = spy() ? "ex_1d" : "ret_1d";
    $("react-basis").textContent = spy() ? "Showing vs SPY: each move minus the market’s move that same session." : "Showing raw moves.";
    if (!state.scores) return;
    const rows = fCalls().filter((c) => c[k] != null);
    const by = {}; rows.forEach((c) => { (by[c.sentiment] = by[c.sentiment] || []).push(c[k]); });
    const labels = SENT.filter((s) => (by[s] || []).length);
    const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const means = labels.map((s) => mean(by[s])), pos = labels.map((s) => by[s].filter((x) => x > 0).length / by[s].length), ns = labels.map((s) => by[s].length);
    const all = rows.map((c) => c[k]);
    $("react-kpis").innerHTML = [
      ["Mentions with a next session", String(all.length), ""],
      [`Average next-session return${spy() ? " vs SPY" : ""}`, all.length ? spct(mean(all), 2) : "—", "all sentiments"],
      [`Share up next session${spy() ? " vs SPY" : ""}`, all.length ? pct(all.filter((x) => x > 0).length / all.length) : "—", ""],
    ].map(([l, v, h]) => `<div class="panel"><p class="label">${l}</p><p class="value">${v}</p><p class="hint">${h}</p></div>`).join("");
    const xl = labels.map((s, i) => `${GLYPH[s]} ${s[0].toUpperCase()}${s.slice(1)} (n=${ns[i]})`);
    const mk = (id, name, data, fmt, yopt) => { destroy(name); charts[name] = new Chart($(id), { type: "bar",
      data: { labels: xl, datasets: [{ data, backgroundColor: labels.map((s) => COL[s]), borderWidth: 0 }] },
      options: Object.assign(baseOpts(), { plugins: { legend: { display: false }, tooltip: { ...tip, callbacks: { label: (c) => `${fmt(c.raw)} (n=${ns[c.dataIndex]})` } } },
        scales: { x: axis({ grid: { display: false }, ticks: { color: "#e7ecf3" } }), y: axis(yopt) } }) }); };
    mk("chart-react-mean", "rMean", means, (v) => spct(v, 2), { ticks: { color: "#8b95a8", callback: (v) => `${(v * 100).toFixed(1)}%` } });
    mk("chart-react-pos", "rPos", pos, (v) => `${pct(v)} up`, { min: 0, max: 1, ticks: { color: "#8b95a8", callback: (v) => `${Math.round(v * 100)}%` } });
  }

  /* ---------- Insights ---------- */
  function renderInsights() {
    Object.keys(charts).filter((k) => k.startsWith("ins-")).forEach(destroy);
    const list = $("insights-list");
    if (!state.insights || !Array.isArray(state.insights.findings)) { list.innerHTML = `<p class="status">Insights are missing. Run ./scripts/run_all.sh then refresh.</p>`; return; }
    if (state.insights.disclaimer) $("insights-disclaimer").textContent = state.insights.disclaimer;
    const nMin = state.insights.n_min || THIN;
    list.innerHTML = state.insights.findings.map((f, i) => {
      const badges = [`<span class="badge">#${f.rank || i + 1}</span>`, `<span class="badge">n=${f.n}</span>`];
      if (f.horizon) badges.push(`<span class="badge">${esc(f.horizon)} horizon</span>`);
      if (f.p_value != null) badges.push(`<span class="badge">p=${Number(f.p_value).toFixed(f.p_value < 0.01 ? 4 : 2)}</span>`);
      if (f.too_few || (f.n != null && f.n < nMin)) badges.push(`<span class="badge warn">too few to trust</span>`);
      if (f.flag) badges.push(`<span class="badge warn">${esc(f.flag)}</span>`);
      else if (f.significant) badges.push(`<span class="badge note">unlikely to be luck alone</span>`);
      return `<article class="panel insight"><div class="meta">${badges.join("")}</div><h2>${esc(f.title)}</h2>
        <p class="sentence">${esc(f.sentence)}</p>${f.chart ? `<div class="chart-box"><canvas id="ins-c-${i}"></canvas></div>` : ""}</article>`;
    }).join("");
    state.insights.findings.forEach((f, i) => { const cv = $(`ins-c-${i}`); if (cv && f.chart) charts[`ins-${i}`] = insightChart(cv, f.chart); });
  }
  function insightChart(canvas, spec) {
    const fmt = spec.y_format || "percent", nl = spec.n_labels;
    const tick = (v) => fmt === "percent" ? `${Math.round(v * 100)}%` : v;
    const many = (spec.labels || []).some((l) => String(l).length > 14) || (spec.labels || []).length > 6;
    const labels = (spec.labels || []).map((l, i) => nl && nl[i] != null ? `${l} (n=${nl[i]})` : l);
    return new Chart(canvas, { type: spec.type || "bar",
      data: { labels, datasets: (spec.datasets || []).map((d) => ({ label: d.label, data: d.values, backgroundColor: d.colors && d.colors.length ? d.colors : "#7aa2ff", borderWidth: 0 })) },
      options: Object.assign(baseOpts(), { indexAxis: many ? "y" : "x",
        plugins: { legend: { display: (spec.datasets || []).length > 1, labels: baseOpts().plugins.legend.labels }, tooltip: { ...tip, callbacks: { label: (c) => {
          const n = nl ? nl[c.dataIndex] : null; return `${c.dataset.label}: ${fmt === "percent" ? pct(c.raw) : c.raw}${n != null ? ` (n=${n}${n < THIN ? ", too few to trust" : ""})` : ""}`; } } } },
        scales: many ? { x: axis({ beginAtZero: true, ticks: { color: "#8b95a8", callback: tick } }), y: axis({ grid: { display: false }, ticks: { color: "#e7ecf3", font: { size: 11 } } }) }
          : { x: axis({ grid: { display: false }, ticks: { color: "#8b95a8", maxRotation: 30 } }), y: axis({ beginAtZero: true, ticks: { color: "#8b95a8", callback: tick } }) } }) });
  }

  /* ---------- wiring ---------- */
  // Inc 14: Inverse Cramer tab (js/cramer-14.js owns its markup and data; it only borrows the loaded prices)
  function renderCramer() { if (window.CramerTab) window.CramerTab.render({ prices: state.prices }); }
  function renderActive() {
    syncCreatorUI();
    ({ timeline: renderTimeline, creators: renderCreators, flips: renderFlips, mentions: renderMentions, reaction: renderReaction, insights: renderInsights, cramer: renderCramer }[state.tab] || renderTimeline)();
    writeHash();
  }
  function syncChromeH() {
    const c = document.getElementById("chrome");
    if (!c) return;
    document.documentElement.style.setProperty("--chrome-h", `${Math.ceil(c.getBoundingClientRect().height)}px`);
  }

  function setTab(tab) {
    state.tab = tab;
    document.querySelectorAll(".tabs button").forEach((b) => { b.classList.toggle("active", b.dataset.tab === tab); b.setAttribute("aria-selected", String(b.dataset.tab === tab)); });
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tab}`));
    document.body.classList.toggle("on-cramer", tab === "cramer");
    renderActive();
  }
  const TABS = ["timeline", "creators", "flips", "mentions", "reaction", "insights", "cramer"];
  let writingHash = false;
  function focusTicker(t) { state.focus = t; if (state.ticker && state.ticker !== t) { state.ticker = ""; $("ticker").value = ""; } setTab("timeline"); }
  function rawHashParam(hash, key) {
    const s = (hash || "").startsWith("#") ? hash.slice(1) : (hash || "");
    for (const part of s.split("&")) {
      const i = part.indexOf("=");
      const k = i < 0 ? part : part.slice(0, i);
      let dec = k;
      try { dec = decodeURIComponent(k); } catch (e) {}
      if (dec === key) return i < 0 ? "" : part.slice(i + 1);
    }
    return null;
  }
  function writeHash() {
    let h = `#tab=${state.tab}`;
    if (state.focus) h += `&t=${encodeURIComponent(state.focus)}`;
    if (state.tf && state.tf !== "D") h += `&tf=${encodeURIComponent(state.tf)}`;
    if (state.creators && state.creators.length) {
      h += `&c=${state.creators.map((n) => encodeURIComponent(n)).join(",")}`;
    }
    if (location.hash === h) return;
    writingHash = true;
    history.replaceState(null, "", h);
    writingHash = false;
  }
  function readHash() {
    const raw = location.hash.slice(1);
    const p = new URLSearchParams(raw);
    const t = p.get("t");
    if (t) state.focus = t.toUpperCase();
    const tab = p.get("tab");
    if (tab && TABS.includes(tab)) state.tab = tab;
    const tf = p.get("tf");
    state.tf = (tf && TIMEFRAMES.includes(tf)) ? tf : "D";
    const cRaw = rawHashParam(location.hash, "c");
    if (cRaw == null) {
      state.creators = null;
    } else {
      const names = cRaw.split(",").map((s) => { try { return decodeURIComponent(s); } catch (e) { return s; } }).filter(Boolean);
      if (state.mentions.length) state.creators = normalizeSel(names);
      else state.creators = names;
    }
  }
  function applyHash() {
    if (writingHash) return;
    const prevTab = state.tab, prevFocus = state.focus, prevCr = state.creators, prevTf = state.tf;
    readHash();
    if (state.focus && state.ticker && state.ticker !== state.focus) { state.ticker = ""; $("ticker").value = ""; }
    if (state.tab === prevTab && state.focus === prevFocus && state.tf === prevTf && sameCreators(prevCr, state.creators)) return;
    syncCreatorUI();
    setTab(state.tab);
  }



  /* ---------- creator blurb panel (I9-BLURB-01 / I9-PANEL-01, layout D2) ---------- */
  const blurbState = { ctx: null, picked: null, userPicked: false };
  function sentLayerOn(s) {
    if (s === "bullish" || s === "bearish" || s === "mixed") return !!state.legend[s];
    return true;
  }
  function blurbContextKey() {
    const cr = isAllCreators() ? "all" : (isNoneCreators() ? "none" : (state.creators || []).join("\t"));
    return [state.focus, state.tf, state.from, state.to, state.sentiment, String(!!state.holdings), cr,
      String(!!state.legend.bullish), String(!!state.legend.bearish), String(!!state.legend.mixed)].join("|");
  }
  function callBarKey(c) {
    const d = snapDate(c);
    return (d != null && d !== "") ? String(d) : String(c.date || "");
  }
  function emptyFocusNote() {
    const tkr = state.focus || "this ticker";
    if (isNoneCreators()) return "No creators selected";
    const calls = focusCalls();
    const noFromCreator = state.focus && !isAllCreators() && !isNoneCreators() && calls.length === 0
      && allCalls().some((c) => c.ticker === state.focus && inFilters(c, { ignoreTicker: true, ignoreCreator: true }));
    if (noFromCreator) return `No calls from the selected creators on ${tkr} in this range.`;
    return `No calls on ${tkr} match the current filters in this range.`;
  }
  function creatorTickerCalls() {
    const name = isSingleCreator() ? state.creators[0] : null;
    if (!name || !state.focus) return [];
    return focusCalls().filter((c) => c.channel === name && sentLayerOn(c.sentiment))
      .slice()
      .sort((a, b) => (b.date || "").localeCompare(a.date || "") || ((b.i || 0) - (a.i || 0)));
  }
  function callsOnBar(date) {
    const name = isSingleCreator() ? state.creators[0] : null;
    if (!name || date == null || date === "") return [];
    const key = String(date);
    return focusCalls().filter((c) => c.channel === name && sentLayerOn(c.sentiment) && callBarKey(c) === key)
      .slice()
      .sort((a, b) => (a.date || "").localeCompare(b.date || "") || ((a.i || 0) - (b.i || 0)));
  }
  function defaultBlurbPick() {
    const list = creatorTickerCalls();
    if (!list.length) return null;
    const c = list[0];
    return { date: callBarKey(c), kind: c.sentiment, i: c.i, fromBar: false };
  }
  function syncBlurbContext() {
    const key = blurbContextKey();
    if (blurbState.ctx === key) return;
    blurbState.ctx = key;
    blurbState.userPicked = false;
    blurbState.picked = isSingleCreator() ? defaultBlurbPick() : null;
  }
  function barIndexForDate(date) {
    if (date == null || date === "" || !lw.bars.length) return null;
    if (lw.barIdx[date] != null) return lw.barIdx[date];
    if (lw.openIdx && lw.openIdx[date] != null) return lw.openIdx[date];
    const u = utcDayStart(date);
    if (u != null && lw.barIdx[u] != null) return lw.barIdx[u];
    return null;
  }
  function ensureBarVisible(date) {
    if (!lw.chart || !lw.bars.length) return false;
    const i = barIndexForDate(date);
    if (i == null) return false;
    const ts = lw.chart.timeScale();
    let vr = null;
    try { vr = ts.getVisibleLogicalRange(); } catch (e) { vr = null; }
    if (vr && i >= vr.from && i <= vr.to) return false;
    const pad = 8;
    ts.setVisibleLogicalRange({
      from: Math.max(0, i - pad) - 0.6,
      to: Math.min(lw.bars.length - 1, i + pad) + 0.2,
    });
    return true;
  }
  function markSelectedMarker() {
    document.querySelectorAll("#chart-overlay .chart-mark.is-selected").forEach((el) => {
      el.classList.remove("is-selected");
      el.removeAttribute("aria-current");
    });
    if (!isSingleCreator() || !blurbState.picked) return;
    const p = blurbState.picked;
    const kind = p.kind, date = String(p.date || "");
    if (!kind || !date || kind === "neutral") return;
    const el = document.querySelector("#chart-overlay .chart-mark[data-kind=\"" + CSS.escape(kind) + "\"][data-date=\"" + CSS.escape(date) + "\"]");
    if (el) {
      el.classList.add("is-selected");
      el.setAttribute("aria-current", "true");
      return;
    }
    // Marker was off-screen (not in the overlay). Scroll to its bar, then redraw and ring.
    if (ensureBarVisible(date) && !markSelectedMarker._scrolling) {
      markSelectedMarker._scrolling = true;
      requestAnimationFrame(() => {
        try { drawOverlays(); } finally { markSelectedMarker._scrolling = false; }
      });
    }
  }
  function appendText(parent, tag, className, value) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.textContent = value == null ? "" : String(value);
    parent.appendChild(el);
    return el;
  }
  function appendBlurbCard(parent, c, highlight) {
    const card = document.createElement("article");
    card.className = "blurb-card" + (highlight ? " is-current" : "");
    const dir = appendText(card, "div", "blurb-dir sent " + (SENT.includes(c.sentiment) ? c.sentiment : "unknown"), "");
    appendText(dir, "span", "blurb-glyph", (GLYPH[c.sentiment] || "·") + " ");
    appendText(dir, "span", "", sentWord(c.sentiment));
    const bd = appendText(card, "div", "blurb-date", fmtLong(c.date));
    if (!SPK.isHost(c)) {
      const tg = appendText(bd, "span", "spk-tag spk-" + SPK.kind(c), SPK.kind(c) + (SPK.kind(c) === "guest" && c.guest_name ? `: ${c.guest_name}` : ""));
      tg.title = "Not counted in the creator's stats";
    }
    const title = (c.title || "").trim();
    appendText(card, "div", "blurb-title", title || "No saved title.");
    const sumField = document.createElement("div");
    sumField.className = "blurb-field";
    appendText(sumField, "span", "blurb-k", "Summary: ");
    const sum = (c.summary || "").trim();
    const sumVal = appendText(sumField, "span", "blurb-v", sum || "No saved summary for this call.");
    if (!sum) sumVal.classList.add("is-empty");
    card.appendChild(sumField);
    const levels = (c.price_talk || "").trim();
    if (levels) {
      const field = document.createElement("div");
      field.className = "blurb-field";
      appendText(field, "span", "blurb-k", "Levels: ");
      appendText(field, "span", "blurb-v", levels);
      card.appendChild(field);
    }
    const href = (c.url || c.video_url || "").trim();
    if (href) {
      const a = document.createElement("a");
      a.className = "blurb-watch";
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = watchLabel(callTimestampSec(c));
      card.appendChild(a);
    }
    parent.appendChild(card);
  }
  function selectedCallIds() {
    const ids = new Set();
    const p = blurbState.picked;
    if (!p) return ids;
    if (p.fromBar) callsOnBar(p.date).forEach((c) => ids.add(c.i));
    else if (p.i != null) ids.add(p.i);
    return ids;
  }
  function renderBlurbList(el) {
    el.textContent = "";
    const calls = creatorTickerCalls();
    const ul = document.createElement("ul");
    ul.className = "blurb-call-list";
    const selected = selectedCallIds();
    calls.forEach((c) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "blurb-call-item" + (selected.has(c.i) ? " is-selected" : "");
      btn.setAttribute("data-date", c.date || "");
      btn.setAttribute("data-i", String(c.i));
      appendText(btn, "span", "sent " + (SENT.includes(c.sentiment) ? c.sentiment : "unknown"), GLYPH[c.sentiment] || "·");
      appendText(btn, "span", "blurb-call-date", fmtLong(c.date));
      if (!SPK.isHost(c)) appendText(btn, "span", "spk-tag spk-" + SPK.kind(c), SPK.kind(c));
      btn.addEventListener("click", () => selectBlurbCall(c, true));
      li.appendChild(btn);
      ul.appendChild(li);
    });
    el.appendChild(ul);
    const first = ul.querySelector(".blurb-call-item.is-selected");
    if (first) first.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function selectBlurbCall(c, user) {
    blurbState.picked = { date: callBarKey(c), kind: c.sentiment, i: c.i, fromBar: false };
    blurbState.userPicked = !!user;
    renderBlurbPanel(false);
    markSelectedMarker();
  }
  function selectBlurbBar(kind, date, user) {
    const rows = callsOnBar(date);
    if (!rows.length) return;
    const sameKind = kind ? rows.filter((c) => c.sentiment === kind) : rows;
    const c = (sameKind[0] || rows[0]);
    blurbState.picked = { date: String(date), kind: kind || c.sentiment, i: c.i, fromBar: true };
    blurbState.userPicked = !!user;
    renderBlurbPanel(false);
    markSelectedMarker();
  }
  function renderBlurbPanel(resetIfNeeded) {
    if (resetIfNeeded) syncBlurbContext();
    const single = isSingleCreator();
    const dp = $("day-panel");
    if (dp) dp.hidden = single;
    if (!single) { ["blurb-strip", "blurb-split"].forEach((id) => { const e = $(id); if (e) e.hidden = true; }); renderDayPanel(); markSelectedMarker(); return; }
    { const sp = $("blurb-split"); if (sp) sp.hidden = false; }
    const strip = $("blurb-strip");
    const listCol = $("blurb-list-col");
    const listEl = $("blurb-list");
    const split = $("blurb-split");
    const body = $("blurb-body");
    const showStrip = !single;
    const listCalls = single ? creatorTickerCalls() : [];
    const showList = single && listCalls.length > 0;
    if (strip) strip.hidden = !showStrip;
    if (listCol) listCol.hidden = !showList;
    if (split) split.classList.toggle("is-split", !!showList);
    const listTitle = $("blurb-list-title");
    if (listTitle && single) listTitle.textContent = state.creators[0] + (state.focus ? " on " + state.focus : "");
    if (showList && listEl) renderBlurbList(listEl);
    if (!body) return;
    body.textContent = "";
    if (!single) {
      appendText(body, "p", "blurb-hint", "Pick one creator to see what they said.");
      markSelectedMarker();
      return;
    }
    if (!listCalls.length) {
      appendText(body, "p", "blurb-hint", emptyFocusNote());
      markSelectedMarker();
      return;
    }
    const picked = blurbState.picked;
    if (!picked) {
      appendText(body, "p", "blurb-hint", emptyFocusNote());
      markSelectedMarker();
      return;
    }
    let rows;
    if (picked.fromBar) rows = callsOnBar(picked.date);
    else {
      const one = listCalls.find((c) => c.i === picked.i);
      rows = one ? [one] : callsOnBar(picked.date);
    }
    if (!rows.length) {
      appendText(body, "p", "blurb-hint", "No saved calls for this bar.");
      markSelectedMarker();
      return;
    }
    const multi = rows.length > 1;
    rows.forEach((c) => appendBlurbCard(body, c, multi && c.i === picked.i));
    markSelectedMarker();
  }

  /* ---------- Inc 10.1: "What was said that day" panel (multi-creator); follows chart clicks ---------- */
  const dayState = { key: null, date: null, ticker: null, tf: null };
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const longDay = (d) => { const [y, m, dd] = d.split("-").map(Number); return `${DOW[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]} ${MON[m - 1]} ${dd}, ${y}`; };
  // The bar a click lands on -> the key calls snap to (intraday: that day's 9:30 bar).
  function dayKeyOfBar(i) {
    const b = lw.bars[i]; if (!b) return null;
    if (isIntraday(state.tf || "D")) { const j = lw.openIdx[b.date]; return j == null ? null : { key: String(barTime(lw.bars[j])), date: b.date }; }
    return { key: String(barTime(b)), date: b.date };
  }
  function setDayFromKey(k) {
    const i = lw.barIdx[k];
    if (i == null) return;
    const r = dayKeyOfBar(i); if (!r) return;
    Object.assign(dayState, r, { ticker: state.focus, tf: state.tf || "D" });
    renderBlurbPanel(false);
    requestAnimationFrame(drawOverlays);
  }
  function dayDefault() {
    let best = -1, pick = null;
    focusCalls().forEach((c) => { const k = callBarKey(c), i = lw.barIdx[k]; if (i != null && i > best) { best = i; pick = k; } });
    Object.assign(dayState, { key: pick, date: pick == null ? null : lw.bars[best].date, ticker: state.focus, tf: state.tf || "D" });
  }
  function dayLabel() {
    const tf = dayState.tf, d = dayState.date;
    if (tf === "W") return `Week of ${longDay(d)}`;
    if (tf === "M") { const [y, m] = d.split("-").map(Number); return `${MON[m - 1]} ${y}`; }
    return longDay(d);
  }
  function dayClose() {
    const tf = dayState.tf;
    if (tf === "W" || tf === "M") {
      const i = lw.barIdx[dayState.key], b = lw.bars[i], p = lw.bars[i - 1];
      return b ? { close: b.close, move: p ? b.close / p.close - 1 : null, span: tf === "W" ? "that week" : "that month" } : null;
    }
    const bars = barsOf(state.focus) || [];
    const i = bars.findIndex((b) => b.date === dayState.date);
    if (i < 0) return null;
    return { close: bars[i].close, move: i > 0 ? bars[i].close / bars[i - 1].close - 1 : null, span: "that session" };
  }


  function renderDayPanel() {
    const host = $("day-panel");
    if (!host) return;
    host.hidden = false;
    if (!state.focus) { host.innerHTML = `<p class="blurb-hint">Pick a ticker.</p>`; return; }
    if (dayState.ticker !== state.focus || dayState.tf !== (state.tf || "D") || dayState.key == null || lw.barIdx[dayState.key] == null) dayDefault();
    if (dayState.key == null) { host.innerHTML = `<p class="day-line"><b>${esc(state.focus)}</b> <span class="dim">· click a candle or marker</span></p><p class="blurb-hint">No calls on ${esc(state.focus)} in this range.</p>`; return; }
    const px = dayClose();
    const rows = focusCalls().filter((c) => callBarKey(c) === dayState.key)
      .sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.channel.localeCompare(b.channel));
    let html = `<p class="day-line"><b>${esc(state.focus)} · ${esc(dayLabel())}</b>` +
      (px ? ` · Close $${px.close.toFixed(2)} ${retCell(px.move, false)}` : ` <span class="dim">· no daily price</span>`) +
      ` <span class="dim">· click a candle or marker to change the day</span></p>`;
    if (!rows.length) { host.innerHTML = html + `<p class="blurb-hint day-none">No calls on this day</p>`; return; }
    html += `<div class="day-scroll"><table class="day-table day-compact"><tbody>`;
    rows.forEach((c, k) => {
      const u = c.url || c.video_url;
      const name = u ? `<a href="${esc(u)}" target="_blank" rel="noopener" title="${c.t ? "Watch at this moment" : "Watch the video"}">${esc(c.channel)}</a>` : esc(c.channel);
      html += `<tr class="day-row"><td class="ch">${name}</td><td class="cl">${sentBadge(c.sentiment, c.is_flip ? c.flip_tag : null)}</td><td class="bl" data-blurb="${k}"></td></tr>`;
    });
    html += `</tbody></table></div>`;
    host.innerHTML = html;
    // Blurbs come from the data: plain text only.
    rows.forEach((c, k) => { const td = host.querySelector(`[data-blurb="${k}"]`); if (td) td.textContent = callBlurb(c); });
  }
  // Inc 10.2: the call's own levels written into its own summary. Numbers are printed exactly as stored; nothing new.
  const pxNum = (v) => String(Number(v));
  function callBlurb(c) {
    const lv = (c.targets || []).filter((g) => g.value != null).map((g) => {
      const txt = g.lo != null && g.hi != null && g.lo !== g.hi ? `${pxNum(g.lo)}–${pxNum(g.hi)}` : pxNum(g.value);
      return g.side === "above" || g.side === "below" ? `${txt} ${g.side}` : txt;
    });
    const sum = (c.summary || "").trim();
    if (!lv.length) return sum;
    const lead = `Watching ${lv.length > 1 ? lv.slice(0, -1).join(", ") + " and " + lv[lv.length - 1] : lv[0]}.`;
    return sum ? `${lead} ${sum}` : lead;
  }

  /* ---------- chart popover ---------- */
  const popState = { pinned: false, key: null };
  function callsForMarker(kind, date) {
    const calls = focusCalls();
    if (kind === "flip") return calls.filter((c) => c.is_flip && String(snapDate(c)) === String(date));
    return calls.filter((c) => String(snapDate(c)) === String(date) && c.sentiment === kind);
  }
  function closeCallPop() {
    const pop = $("call-pop");
    if (pop) { pop.hidden = true; pop.innerHTML = ""; }
    popState.pinned = false;
    popState.key = null;
  }
  function placeCallPop(anchor) {
    const pop = $("call-pop");
    if (!pop || pop.hidden || !anchor) return;
    const r = anchor.getBoundingClientRect();
    const pad = 8;
    const pw = pop.offsetWidth, ph = pop.offsetHeight;
    let left = r.left + r.width / 2 - pw / 2;
    let top = r.bottom + 8;
    left = Math.min(Math.max(pad, left), Math.max(pad, window.innerWidth - pw - pad));
    if (top + ph > window.innerHeight - pad) top = r.top - ph - 8;
    top = Math.min(Math.max(pad, top), Math.max(pad, window.innerHeight - ph - pad));
    pop.style.left = left + "px";
    pop.style.top = top + "px";
  }
  function openCallPop(kind, date, anchor, pinned) {
    const pop = $("call-pop");
    if (!pop || !anchor) return;
    const rows = callsForMarker(kind, date);
    if (!rows.length) return;
    const key = kind + "|" + date;
    popState.pinned = !!pinned;
    popState.key = key;
    pop.style.pointerEvents = pinned ? "auto" : "none";
    pop.innerHTML = rows.map((c) => {
      const tag = c.is_flip && c.flip_tag ? ` · ${esc(TAG_LABEL[c.flip_tag] || c.flip_tag)}` : "";
      const href = c.url || c.video_url || "";
      const watch = href
        ? `<a href="${esc(href)}" target="_blank" rel="noopener">Watch</a>`
        : `<span class="novid">no video link</span>`;
      return `<div class="call-pop-row"><div>${esc(c.channel)} · ${esc(fmtD(c.date))} · ${GLYPH[c.sentiment] || ""} ${esc(c.sentiment)}${tag}</div>${watch}</div>`;
    }).join("");
    pop.hidden = false;
    placeCallPop(anchor);
  }
  function bindCallPop() {
    const overlay = $("chart-overlay");
    if (!overlay || overlay.dataset.popBound) return;
    overlay.dataset.popBound = "1";
    const targetOf = (e) => e.target.closest && (e.target.closest(".chart-flip-ring") || e.target.closest(".chart-mark"));
    const onMark = (kind, date, el, pinned) => {
      closeCallPop();
      if (isSingleCreator()) {
        if (kind && kind !== "flip") selectBlurbBar(kind, date, true);
        return;
      }
      if (date != null && date !== "") setDayFromKey(/^\d+$/.test(String(date)) ? Number(date) : date);
    };
    overlay.addEventListener("click", (e) => {
      const el = targetOf(e);
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      onMark(el.getAttribute("data-kind"), el.getAttribute("data-date"), el, true);
    });
    overlay.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const el = targetOf(e);
      if (!el) return;
      e.preventDefault();
      onMark(el.getAttribute("data-kind"), el.getAttribute("data-date"), el, true);
    });
    overlay.addEventListener("pointerout", (e) => {
      if (popState.pinned) return;
      const pop = $("call-pop");
      const next = e.relatedTarget;
      if (pop && next && (pop.contains(next) || overlay.contains(next))) return;
      closeCallPop();
    });
  }

  /* ---------- holdings editor ---------- */
  function renderHoldingsList() {
    const ul = $("holdings-list");
    if (!ul) return;
    ul.innerHTML = HOLDINGS.map((t) => `<li data-t="${esc(t)}"><span>★ ${esc(t)}</span><button type="button" data-remove="${esc(t)}" aria-label="Remove ${esc(t)}">Remove</button></li>`).join("")
      || `<li class="dim">No tickers in holdings.</li>`;
    const btn = $("holdings"), filter = $("holdings-filter");
    if (btn) btn.setAttribute("aria-pressed", String(!!state.holdings));
    if (filter) filter.checked = !!state.holdings;
  }
  function refreshHoldingsUI() {
    renderHoldingsList();
    const sel = $("ticker");
    if (sel) {
      const cur = sel.value;
      fill(sel, uniq(state.mentions.map((r) => r.ticker)), "All tickers");
      sel.value = cur;
    }
    renderActive();
  }
  function addHolding(raw) {
    const t = String(raw || "").trim().toUpperCase();
    if (!t) return;
    if (!HOLDINGS.includes(t)) {
      HOLDINGS = HOLDINGS.concat([t]);
      saveHoldings(HOLDINGS);
      refreshHoldingsUI();
    } else {
      renderHoldingsList();
    }
  }
  function removeHolding(t) {
    t = String(t || "").trim().toUpperCase();
    const next = HOLDINGS.filter((x) => x !== t);
    if (next.length === HOLDINGS.length) return;
    HOLDINGS = next;
    saveHoldings(HOLDINGS);
    refreshHoldingsUI();
  }
  function resetHoldings() {
    if (!confirm("Clear your holdings list?")) return;
    HOLDINGS = DEFAULT_HOLDINGS.slice();
    saveHoldings(HOLDINGS);
    refreshHoldingsUI();
  }
  function setHoldingsPanel(open) {
    const panel = $("holdings-panel"), btn = $("holdings");
    if (!panel) return;
    panel.hidden = !open;
    if (btn) btn.setAttribute("aria-expanded", String(!!open));
    if (open) {
      renderHoldingsList();
      // keep the panel inside the viewport
      const r = panel.getBoundingClientRect();
      if (r.right > window.innerWidth - 8) panel.style.left = "auto", panel.style.right = "0";
      else panel.style.left = "0", panel.style.right = "auto";
    }
  }
  function holdingsPanelOpen() {
    const panel = $("holdings-panel");
    return !!(panel && !panel.hidden);
  }

  function creatorPanelOpen() {
    const panel = $("channel-menu");
    return !!(panel && !panel.hidden);
  }
  function placeCreatorPanel() {
    const panel = $("channel-menu"), btn = $("channel-btn");
    if (!panel || panel.hidden || !btn) return;
    const pad = 8;
    const r = btn.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const pw = Math.min(280, Math.max(160, vw - pad * 2));
    panel.style.position = "fixed";
    panel.style.width = pw + "px";
    panel.style.maxHeight = Math.max(120, vh - pad * 2) + "px";
    panel.style.right = "auto";
    // measure after width/maxHeight applied
    const ph = Math.min(panel.scrollHeight || 0, vh - pad * 2) || panel.getBoundingClientRect().height;
    let left = r.left;
    if (left + pw > vw - pad) left = vw - pad - pw;
    if (left < pad) left = pad;
    let top = r.bottom + 6;
    if (top + ph > vh - pad) {
      const above = r.top - 6 - ph;
      top = above >= pad ? above : Math.max(pad, vh - pad - ph);
    }
    panel.style.left = left + "px";
    panel.style.top = top + "px";
  }
  function setCreatorPanel(open) {
    const panel = $("channel-menu"), btn = $("channel-btn");
    if (!panel) return;
    panel.hidden = !open;
    if (btn) btn.setAttribute("aria-expanded", String(!!open));
    if (open) {
      if (holdingsPanelOpen()) setHoldingsPanel(false);
      renderCreatorList();
      placeCreatorPanel();
    }
  }
  function creatorCounts() {
    const src = allCalls().length ? allCalls() : state.mentions;
    const m = new Map();
    allCreatorNames().forEach((n) => m.set(n, 0));
    src.forEach((c) => {
      if (state.from && c.date && c.date < state.from) return;
      if (state.to && c.date && c.date > state.to) return;
      if (state.sentiment && c.sentiment !== state.sentiment) return;
      if (state.holdings && !isHold(c.ticker)) return;
      if (state.ticker && c.ticker !== state.ticker) return;
      if (m.has(c.channel)) m.set(c.channel, m.get(c.channel) + 1);
      else m.set(c.channel, 1);
    });
    return m;
  }
  function renderCreatorList() {
    const ul = $("creator-list");
    if (!ul) return;
    const counts = creatorCounts();
    ul.innerHTML = allCreatorNames().map((n) => {
      const checked = !isAllCreators() && !isNoneCreators() && state.creators.includes(n);
      return `<li><label><input type="checkbox" class="creator-check" data-creator-check data-creator="${esc(n)}" value="${esc(n)}"${checked ? " checked" : ""}>${esc(n)} <span class="n">(${counts.get(n) || 0})</span></label></li>`;
    }).join("");
  }
  function syncCreatorUI() {
    const btn = $("channel-btn");
    if (btn) btn.textContent = creatorBtnLabel();
    const chip = $("creator-chip");
    const chipText = $("creator-chip-text");
    const label = creatorChipText();
    if (chip) {
      chip.hidden = isAllCreators();
      if (chipText) chipText.textContent = label.replace(/\s*✕\s*$/, "").trim();
      else chip.childNodes[0] && (chip.childNodes[0].textContent = label);
    }
    if (creatorPanelOpen()) renderCreatorList();
  }

  function bind() {
    const on = (id, ev, fn) => $(id).addEventListener(ev, fn);
    ["from", "to", "ticker", "sentiment"].forEach((id) => on(id, "change", (e) => { state[id] = e.target.value; renderActive(); }));
    const chBtn = $("channel-btn");
    if (chBtn) chBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setCreatorPanel(!creatorPanelOpen());
    });
    const chAll = $("creator-all");
    if (chAll) chAll.addEventListener("click", (e) => { e.stopPropagation(); setCreators(null); syncCreatorUI(); renderActive(); });
    const chNone = $("creator-none");
    if (chNone) chNone.addEventListener("click", (e) => { e.stopPropagation(); setCreators([]); syncCreatorUI(); renderActive(); });
    const chList = $("creator-list");
    if (chList) chList.addEventListener("change", (e) => {
      const box = e.target.closest && e.target.closest(".creator-check");
      if (!box) return;
      const name = box.getAttribute("data-creator") || box.value;
      if (isAllCreators()) {
        setCreators(box.checked ? [name] : []);
      } else if (isNoneCreators()) {
        setCreators(box.checked ? [name] : []);
      } else if (box.checked) {
        setCreators(state.creators.concat([name]));
      } else {
        setCreators(state.creators.filter((n) => n !== name));
      }
      syncCreatorUI();
      renderActive();
    });
    const chipClear = $("creator-chip");
    if (chipClear) chipClear.addEventListener("click", (e) => {
      const x = e.target.closest && e.target.closest("[data-clear], .creator-chip-x, .clear");
      if (!x && e.target !== chipClear) return;
      if (!x && !e.target.closest("[data-clear-creators], .creator-chip")) return;
      setCreators(null);
      syncCreatorUI();
      renderActive();
    });
    window.addEventListener("resize", () => { if (creatorPanelOpen()) placeCreatorPanel(); });
    const holdBtn = $("holdings");
    if (holdBtn) holdBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setHoldingsPanel(!holdingsPanelOpen());
    });
    const holdFilter = $("holdings-filter");
    if (holdFilter) holdFilter.addEventListener("change", () => {
      state.holdings = !!holdFilter.checked;
      if ($("holdings")) $("holdings").setAttribute("aria-pressed", String(state.holdings));
      renderActive();
    });
    const holdAdd = $("holdings-add");
    if (holdAdd) holdAdd.addEventListener("submit", (e) => {
      e.preventDefault();
      const input = $("holdings-input");
      addHolding(input ? input.value : "");
      if (input) input.value = "";
    });
    const holdList = $("holdings-list");
    if (holdList) holdList.addEventListener("click", (e) => {
      const b = e.target.closest("[data-remove]");
      if (b) removeHolding(b.getAttribute("data-remove"));
    });
    const holdReset = $("holdings-reset");
    if (holdReset) holdReset.addEventListener("click", resetHoldings);
    bindCallPop();
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if ($("call-pop") && !$("call-pop").hidden) { closeCallPop(); e.preventDefault(); return; }
      if (creatorPanelOpen()) { setCreatorPanel(false); e.preventDefault(); return; }
      if (holdingsPanelOpen()) { setHoldingsPanel(false); e.preventDefault(); }
    });
    document.addEventListener("pointerdown", (e) => {
      const pop = $("call-pop");
      if (pop && !pop.hidden && !pop.contains(e.target) && !(e.target.closest && e.target.closest("#chart-overlay .chart-mark, #chart-overlay .chart-flip-ring"))) {
        closeCallPop();
      }
      if (holdingsPanelOpen() && !(e.target.closest && e.target.closest(".hold-wrap"))) setHoldingsPanel(false);
      if (creatorPanelOpen() && !(e.target.closest && e.target.closest(".creator-wrap"))) setCreatorPanel(false);
    });
    applyLegendPrototype();
    paintLegendSentiment();
    bindLegendTip();
    const tfSwitch = $("tf-switch");
    if (tfSwitch && !tfSwitch.dataset.bound) {
      tfSwitch.dataset.bound = "1";
      tfSwitch.addEventListener("click", (e) => {
        const b = e.target.closest && e.target.closest("[data-tf]");
        if (b) setTimeframe(b.getAttribute("data-tf"));
      });
    }
    syncTfButtons();
    window.addEventListener("hashchange", applyLegendPrototype);
    document.querySelectorAll("#chart-legend .leg-btn").forEach((b) => {
      b.addEventListener("click", () => {
        const k = b.dataset.layer;
        if (!LEGEND_KEYS.includes(k)) return;
        state.legend[k] = !state.legend[k];
        saveLegend(state.legend);
        applyLegendVisibility();
        if (k === "bullish" || k === "bearish" || k === "mixed") renderBlurbPanel(true);
      });
    });
    syncLegendButtons();
    renderHoldingsList();
    const setBasis = (b) => { state.basis = b; $("basis-raw").classList.toggle("on", b === "raw"); $("basis-spy").classList.toggle("on", b === "spy");
      $("basis-raw").setAttribute("aria-pressed", String(b === "raw")); $("basis-spy").setAttribute("aria-pressed", String(b === "spy")); renderActive(); };
    on("basis-raw", "click", () => setBasis("raw")); on("basis-spy", "click", () => setBasis("spy"));
    on("reset", "click", () => {
      Object.assign(state, { from: state.minDate, to: state.maxDate, creators: null, ticker: "", sentiment: "", holdings: false, search: "" });
      $("from").value = state.from; $("to").value = state.to; ["ticker", "sentiment"].forEach((id) => { $(id).value = ""; });
      $("tsearch").value = ""; $("holdings").setAttribute("aria-pressed", "false");
      if ($("holdings-filter")) $("holdings-filter").checked = false;
      setCreatorPanel(false);
      setBasis("raw");
    });
    on("tsearch", "input", (e) => { state.search = e.target.value; renderList(); });
    $("tlist").addEventListener("click", (e) => { const it = e.target.closest(".titem"); if (it) { state.focus = it.dataset.t; renderTimeline(); writeHash(); } });
    $("tlist").addEventListener("keydown", (e) => { if (e.key === "Enter") { const it = e.target.closest(".titem"); if (it) { state.focus = it.dataset.t; renderTimeline(); writeHash(); } } });
    document.body.addEventListener("click", (e) => {
      const cr = e.target.closest && e.target.closest(".creator-link, [data-creator]");
      if (cr && cr.classList.contains("creator-link")) {
        e.preventDefault();
        e.stopPropagation();
        clickCreator(cr.getAttribute("data-creator"), !!(e.ctrlKey || e.metaKey));
        return;
      }
      const f = e.target.closest("[data-focus]");
      if (f && !e.target.closest("a") && !e.target.closest(".creator-link")) focusTicker(f.dataset.focus);
    }, true);
    document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
    window.addEventListener("hashchange", applyHash);
    bindLaneTips();
    if ($("calls-scroll")) {
      $("calls-scroll").addEventListener("scroll", updateCallsScrollCue, { passive: true });
      new ResizeObserver(updateCallsScrollCue).observe($("calls-scroll"));
    }

    const sorter = (sel, attr, sk, fn) => document.querySelectorAll(sel).forEach((th) => th.addEventListener("click", (e) => {
      e.stopPropagation(); const key = th.dataset[attr];
      if (state[sk].key === key) state[sk].dir *= -1; else state[sk] = { key, dir: ["date", "channel", "ticker", "sentiment"].includes(key) ? (key === "date" ? -1 : 1) : -1 };
      fn();
    }));
    sorter("th[data-sort]", "sort", "sort", renderMentions);
  }
  function fill(sel, vals, all) {
    sel.innerHTML = `<option value="">${all}</option>` + vals.map((v) => `<option value="${esc(v)}">${esc(v)}${isHold(v) ? " ★" : ""}</option>`).join("");
  }

  function applyFreshness(scores) {
    const el = $("freshness");
    if (!el || typeof freshnessBanner !== "function") return;
    const msg = freshnessBanner(scores && scores.generated_at);
    if (!msg) { el.hidden = true; el.textContent = ""; return; }
    el.textContent = msg;
    el.hidden = false;
  }

  async function init() {
    if (typeof Chart !== "undefined") { Chart.defaults.font.family = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'; Chart.defaults.color = "#8b95a8"; Chart.defaults.animation = false; }
    readHash(); bind();
    const kickChrome = () => { syncChromeH(); requestAnimationFrame(syncChromeH); };
    kickChrome();
    window.addEventListener("resize", syncChromeH);
    if (window.ResizeObserver) { const ch = document.getElementById("chrome"); if (ch) new ResizeObserver(syncChromeH).observe(ch); }
    try {
      const raw = await fetchJson(cfg.dataUrl);
      state.mentions = (Array.isArray(raw) ? raw : (raw && raw.mentions) || []).map((r, i) => r && typeof r === "object" ? {
        i, ticker: String(r.ticker || "").trim().toUpperCase() || "—", channel: String(r.channel || "").trim() || "Unknown", date: String(r.date || "").trim().slice(0, 10),
        sentiment: String(r.sentiment || "").trim().toLowerCase() || "unknown", price_talk: String(r.price_talk || "").trim(), summary: String(r.summary || "").trim(),
        title: String(r.title || "").trim(),
        t: (r.t == null || r.t === "") ? null : (Number.isFinite(Number(r.t)) ? Number(r.t) : null),
        video_id: String(r.video_id || "").trim(),
        url: String(r.url || "").trim() || String(r.video_url || "").trim(),
        video_url: String(r.video_url || "").trim(),
        speaker: SPK.norm(r.speaker), guest_name: String(r.guest_name || "").trim(), joint_with: String(r.joint_with || "").trim() } : null).filter(Boolean);
    } catch (e) { status(`Could not load mentions from ${cfg.dataUrl}: ${e.message}`, true); applyFreshness(null); return; }
    const [sc, ins, px] = await Promise.allSettled([fetchJson(cfg.scoresUrl), fetchJson(cfg.insightsUrl), fetchJson(cfg.pricesUrl)]);
    state.scores = sc.status === "fulfilled" ? sc.value : null;
    // Inc 14: scores.json rows point back at mentions.json by index; copy the speaker tags across.
    if (state.scores && Array.isArray(state.scores.calls)) {
      const byI = new Map(state.mentions.map((m) => [m.i, m]));
      state.scores.calls.forEach((c) => { const m = byI.get(c.i); const ok = m && m.video_id === c.video_id;
        c.speaker = ok ? m.speaker : "host"; c.guest_name = ok ? m.guest_name : ""; c.joint_with = ok ? m.joint_with : ""; });
    }
    state.insights = ins.status === "fulfilled" ? ins.value : null;
    state.prices = px.status === "fulfilled" ? px.value : null;
    if (state.scores && state.scores.thin_n) THIN = state.scores.thin_n;
    const errs = [[sc, "scores"], [ins, "insights"], [px, "prices"]].filter(([r]) => r.status !== "fulfilled").map(([r, n]) => `${n} (${r.reason && r.reason.message})`);
    if (errs.length) status(`Some data did not load: ${errs.join("; ")}. Run ./scripts/run_all.sh, then refresh.`, true);
    applyFreshness(state.scores);
    const dates = state.mentions.map((r) => r.date).filter(Boolean).sort();
    state.minDate = state.from = dates[0] || ""; state.maxDate = state.to = dates[dates.length - 1] || "";
    $("from").value = state.from; $("to").value = state.to;
    if (Array.isArray(state.creators)) state.creators = normalizeSel(state.creators);
    fill($("ticker"), uniq(state.mentions.map((r) => r.ticker)), "All tickers");
    renderCreatorList();
    syncCreatorUI();
    kickChrome();
    $("flip-def-short").textContent = flipDefText(true);
    const spyBars = barsOf("SPY");
    const gen = state.scores && state.scores.generated_at ? new Date(state.scores.generated_at) : null;
    $("stamp").innerHTML = `${state.mentions.length} mentions · ${uniq(state.mentions.map((r) => r.channel)).length} creators<br>prices through ${spyBars ? fmtD(spyBars[spyBars.length - 1].date) : "—"}${gen ? ` · scored ${gen.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}` : ""}`;
    setTab(state.tab);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
