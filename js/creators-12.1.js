/* Inc 12.1 mockup: round 1 A's profile layout, trimmed (bio + style chips + one quote, topic chips, stock cards, SPY/QQQ, recent market takes).
   Style/topic chips and the quote come from data/creators.json (tests/build_creators_data.py: fixed regex word counts over transcripts + YouTube meta).
   Based on Inc 12: Creators tab = one creator's profile page.
   Layout: round 1 option A's two-column card style. Content: round 3 only (bio, SPY/QQQ cards, top 8 stock cards).
   v2.js calls window.CreatorsPage.render({ mentions, creators, from, to }) whenever the Creators tab renders.
   Bios: data/creator-bios.json.
   No hit rates, no AI, no network calls beyond the two same-origin JSON files.
   Inc 12.3: sentiment tiles are hoverable (instant dark tooltip) and clickable (select that call on the card).
   Inc 14: host-only counts, tiles and cards (speaker tags); separate Guest calls section. */
(() => {
  const BIOS_URL = "data/creator-bios.json";
  const SPK = window.SpeakerTags;
  const MARKET = ["SPY", "QQQ"];
  const TOP_N = 8;
  /* round 1 A's definition of a "market" ticker (index ETFs, volatility, rates, metals, oil) */
  const MARKET_FEED = ["SPY", "QQQ", "DIA", "IWM", "RSP", "TQQQ", "TLT", "VIX", "UVXY", "GLD", "SLV", "USO"];
  const FEED_FIRST = 6, FEED_STEP = 8;
  /* Style chip rule (fixed; documented in the Inc 12.1 report):
     format  - "Live streams" if >= 60% of their videos were live (needs >= 2 videos with YouTube metadata)
     approach- "Technical" (charts/levels), "Options", "Fundamentals" (earnings), "Long-term": theme rate >= 10 per 10k transcript words
               AND the theme appears in >= 60% of their transcripts (needs >= 3 transcripts and >= 20,000 words); highest rate first
     length  - "Long sessions" if median video >= 90 min, "Short videos" if <= 15 min (needs >= 2 videos)
     order: format, approach, length; max 3. No chip when its data minimum isn't met. */
  const APPROACH = { charts: "Technical", options: "Options", fundamentals: "Fundamentals", longterm: "Long-term" };
  function styleChips(c) {
    if (!c) return [];
    const vids = (c.videos || []).length, out = [];
    if (vids >= 2 && c.live_share != null && c.live_share >= 0.6) out.push("Live streams");
    if (c.transcripts >= 3 && c.words >= 20000) {
      (c.themes || []).filter((t) => APPROACH[t.key] && t.per10k >= 10 && t.videos / c.transcripts >= 0.6)
        .sort((a, b) => b.per10k - a.per10k || a.key.localeCompare(b.key)).forEach((t) => out.push(APPROACH[t.key]));
    }
    if (vids >= 2 && c.median_dur_min != null) { if (c.median_dur_min >= 90) out.push("Long sessions"); else if (c.median_dur_min <= 15) out.push("Short videos"); }
    return out.slice(0, 3);
  }
  /* Topic row: any theme in >= 50% of their transcripts at >= 1 per 10k words (needs >= 3 transcripts),
     minus themes already shown as style chips, highest rate first, max 6. Labels only. */
  function topicChips(c, shown) {
    if (!c || c.transcripts < 3) return [];
    const used = new Set(Object.keys(APPROACH).filter((k) => shown.includes(APPROACH[k])));
    return (c.themes || []).filter((t) => !used.has(t.key) && t.per10k >= 1 && t.videos / c.transcripts >= 0.5)
      .sort((a, b) => b.per10k - a.per10k || a.label.localeCompare(b.label)).slice(0, 6).map((t) => t.label);
  }
  /* One quote: newest <= 12-word first-person excerpt ("I think", "I'm", ...) from their most-used approach theme; none if there isn't one. */
  function quote(c) {
    if (!c) return null;
    const th = (c.themes || []).filter((t) => APPROACH[t.key] && t.examples && t.examples.length).sort((a, b) => b.per10k - a.per10k)[0];
    // same first-person test the builder uses to prefer an excerpt; without one, no quote is shown
    const FIRST_PERSON = /\bI('m| think| like| want| would| believe| love| hate| don't)\b/;
    const e = th && th.examples.find((x) => x.text.replace(/…/g, "").trim().split(/\s+/).length <= 12 && FIRST_PERSON.test(x.text));
    if (!e) return null;
    const v = (c.videos || []).find((x) => x.id === e.vid);
    const base = v && isHttps(v.url) ? v.url : `https://www.youtube.com/watch?v=${encodeURIComponent(e.vid)}`;
    return { text: e.text, date: e.date, t: e.t, url: `${base}${base.includes("?") ? "&" : "?"}t=${Math.floor(e.t || 0)}s` };
  }
  let CJ = {};
  const creatorsReady = fetch("data/creators.json", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((j) => { CJ = (j && j.creators) || {}; }).catch(() => { CJ = {}; })
    .then(() => { if (lastArgs) render(lastArgs); });
  let lastArgs = null;
  const GLYPH = { bullish: "▲", bearish: "▼", mixed: "◆", neutral: "●" };
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtD = (d) => { const [, m, dd] = String(d).split("-").map(Number); return m ? `${MON[m - 1]} ${dd}` : "—"; };
  const ts = (t) => { t = Math.floor(t || 0); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = String(t % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`; };
  const isHttps = (u) => { try { return new URL(u).protocol === "https:"; } catch (e) { return false; } };
  const watch = (x) => {
    const u = isHttps(x.url) ? x.url : isHttps(x.video_url) ? x.video_url : "";
    if (!u) return "";
    const timed = x.t != null && Number.isFinite(x.t) && /[?&]t=/.test(u);
    return `<a class="cr-watch" href="${esc(u)}" target="_blank" rel="noopener noreferrer">${timed ? `Watch at ${ts(x.t)}` : "Watch video"}</a>`;
  };
  const badge = (s) => `<span class="sent ${esc(s)}">${GLYPH[s] || "·"} ${esc(s)}</span>`;
  let cardMentions = {};
  const strip = (tk, xs) => `<span class="cr-strip" role="group" aria-label="${xs.length} mention${xs.length === 1 ? "" : "s"}, oldest to newest">${xs.map((x, i) => `<button type="button" class="cr-tile s-${esc(x.sentiment)}${i === xs.length - 1 ? " is-active" : ""}" data-tk="${esc(tk)}" data-idx="${i}" aria-pressed="${i === xs.length - 1 ? "true" : "false"}" aria-label="${esc(fmtD(x.date))} ${esc(x.sentiment)}"></button>`).join("")}</span>`;

  /* ---------- bios (read only; any problem hides the slot) ---------- */
  let bios = null, biosState = "loading", last = null;
  const biosReady = fetch(BIOS_URL, { cache: "no-store" })
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .then((j) => { const root = j && typeof j === "object" && !Array.isArray(j) ? (j.creators && typeof j.creators === "object" ? j.creators : j) : null; bios = root; biosState = root ? "ok" : "bad"; })
    .catch(() => { bios = null; biosState = "missing"; })
    .then(() => { if (last) fillBio(last.ch); });
  function bioEntry(ch) {
    const e = bios && Object.prototype.hasOwnProperty.call(bios, ch) ? bios[ch] : null;
    if (!e || typeof e !== "object" || typeof e.bio !== "string" || !e.bio.trim()) return null;
    const sources = (Array.isArray(e.sources) ? e.sources : []).map((s) => typeof s === "string" ? { url: s, title: "" } : (s && typeof s === "object" ? { url: String(s.url || ""), title: String(s.title || "") } : null))
      .filter((s) => s && isHttps(s.url));
    return { bio: e.bio.trim(), sources, confidence: typeof e.confidence === "string" ? e.confidence : "" };
  }
  function fillBio(ch) {
    const slot = $("cr-bio"); if (!slot) return;
    const e = biosState === "ok" ? bioEntry(ch) : null;
    slot.querySelector(".cr-bio-text").hidden = !e;
    slot.hidden = !e && !slot.querySelector(".cr-chips");
    if (!e) { slot.querySelector(".cr-src-btn").hidden = true; slot.querySelector(".cr-src-list").hidden = true; return; }
    slot.querySelector(".cr-bio-text").textContent = e.bio;
    const btn = slot.querySelector(".cr-src-btn"), list = slot.querySelector(".cr-src-list");
    list.textContent = ""; list.hidden = true; btn.setAttribute("aria-expanded", "false");
    btn.hidden = !e.sources.length;
    e.sources.forEach((s) => {
      const li = document.createElement("li"), a = document.createElement("a");
      a.href = s.url; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.textContent = s.title || s.url; li.appendChild(a); list.appendChild(li);
    });
    if (e.confidence) { const li = document.createElement("li"); li.className = "cr-conf"; li.textContent = `Confidence: ${e.confidence}`; list.appendChild(li); }
  }

  /* ---------- page ---------- */
  function card(tk, xs, kind) {
    const x = xs[xs.length - 1];
    return `<div class="cr-item" data-ticker="${esc(tk)}">
      <div class="cr-item-h"><b>${esc(tk)}</b>${strip(tk, xs)}</div>
      <p class="cr-k">Latest · ${esc(fmtD(x.date))} ${badge(x.sentiment)}</p>
      <button type="button" class="cr-take" aria-expanded="false" title="${esc(x.summary)}">${esc(x.summary || "No summary stored")}</button>
      <p class="cr-f">${watch(x)}</p></div>`;
  }
  function feedItem(x, i) {
    return `<li class="cr-feed-i"${i >= FEED_FIRST ? " hidden" : ""}><div class="cr-feed-h"><span class="cr-date">${esc(fmtD(x.date))}</span><b>${esc(x.ticker)}</b>${badge(x.sentiment)}<span class="cr-sp"></span>${watch(x)}</div>
      <button type="button" class="cr-take" aria-expanded="false" title="${esc(x.summary)}">${esc(x.summary || "No summary stored")}</button></li>`;
  }
  /* Inc 14: guests' calls on this channel, grouped by guest (not counted in the creator's stats) */
  const GUEST_FIRST = 5;
  function guestItem(x) {
    return `<li class="cr-guest-i"><div class="cr-feed-h"><span class="cr-date">${esc(fmtD(x.date))}</span><b>${esc(x.ticker)}</b>${badge(x.sentiment)}<span class="cr-sp"></span>${watch(x)}</div>
      <p class="cr-guest-s">${esc(x.summary || "No summary stored")}</p></li>`;
  }
  function guestSection(sel, guests) {
    const by = {};
    guests.forEach((x) => { const k = x.guest_name || "Unnamed guest"; (by[k] = by[k] || []).push(x); });
    const names = Object.keys(by).sort((a, b) => by[b].length - by[a].length || (a === "Unnamed guest") - (b === "Unnamed guest") || a.localeCompare(b));
    const body = names.length ? names.map((g) => {
      const xs = by[g].slice().reverse(), head = xs.slice(0, GUEST_FIRST), rest = xs.slice(GUEST_FIRST);
      return `<div class="cr-guest" data-guest="${esc(g)}"><div class="cr-guest-h"><b>${esc(g)}</b><span>${xs.length} call${xs.length === 1 ? "" : "s"}</span></div>
        <ul class="cr-guest-list">${head.map(guestItem).join("")}</ul>${rest.length ? `<details class="cr-guest-more"><summary>Show ${rest.length} more</summary><ul class="cr-guest-list">${rest.map(guestItem).join("")}</ul></details>` : ""}</div>`;
    }).join("") : `<p class="cr-note">No guest calls in this date range.</p>`;
    return `<section class="cr-card" id="cr-guests"><h3>Guest calls</h3><p class="cr-note">What guests said on ${esc(sel)}'s channel, newest first. Not counted in ${esc(sel)}'s stats.</p>${body}</section>`;
  }
  function render(o) {
    lastArgs = o;
    cardMentions = {};
    hideTip();
    const root = $("cr-root"); if (!root) return;
    const M = (o && o.mentions) || [];
    const counts = {}; M.forEach((x) => { counts[x.channel] = (counts[x.channel] || 0) + 1; });
    const names = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b));
    const sel = o && Array.isArray(o.creators) && o.creators.length === 1 && counts[o.creators[0]] ? o.creators[0] : null;
    const pick = `<div class="cr-pick"><label for="cr-creator">Creator</label><select id="cr-creator">${sel ? "" : `<option value="" selected>Pick a creator…</option>`}${names.map((k) => `<option value="${esc(k)}"${k === sel ? " selected" : ""}>${esc(k)}</option>`).join("")}</select></div>`;
    if (!sel) {
      last = null;
      root.innerHTML = pick + `<p class="cr-note">Pick one creator to see who they are and what they think of the market and their top stocks.</p>`;
    } else {
      const f = (o && o.from) || "0000", t = (o && o.to) || "9999";
      const allRows = M.filter((x) => x.channel === sel && x.date >= f && x.date <= t)
        .sort((a, b) => a.date.localeCompare(b.date) || (a.t || 0) - (b.t || 0));
      // Inc 14: stats, tiles and cards use the host's own calls; a joint broadcast counts once for this host.
      const rows = SPK.dedupeJoint(allRows.filter(SPK.isHost), true);
      const guests = allRows.filter((x) => SPK.kind(x) === "guest");
      const nOther = allRows.filter((x) => { const k = SPK.kind(x); return k === "unclear" || k === "clip"; }).length;
      const by = {}; rows.forEach((x) => { (by[x.ticker] = by[x.ticker] || []).push(x); });
      const d0 = allRows.length ? allRows[0].date : null, d1 = allRows.length ? allRows[allRows.length - 1].date : null;
      const range = !allRows.length ? "no videos in this date range" : d0 === d1 ? fmtD(d0) : `${fmtD(d0)} – ${fmtD(d1)}`;
      const top = Object.entries(by).filter(([tk]) => !MARKET.includes(tk))
        .map(([tk, xs]) => ({ tk, xs, vids: new Set(xs.map((x) => x.video_id)).size }))
        .sort((a, b) => b.xs.length - a.xs.length || b.vids - a.vids || a.tk.localeCompare(b.tk)).slice(0, TOP_N);
      MARKET.forEach((tk) => { if (by[tk]) cardMentions[tk] = by[tk]; });
      top.forEach((s) => { cardMentions[s.tk] = s.xs; });
      const mk = MARKET.filter((tk) => by[tk]);
      const market = mk.length
        ? `<div class="cr-market-grid">${MARKET.map((tk) => by[tk] ? card(tk, by[tk], "market") : `<div class="cr-item cr-missing" data-ticker="${tk}"><div class="cr-item-h"><b>${tk}</b></div><p class="cr-note">No ${tk} calls in this date range.</p></div>`).join("")}</div>`
        : `<p class="cr-note">No SPY or QQQ calls in this date range.</p>`;
      const latestIdx = new Set(MARKET.map((tk) => by[tk] && by[tk][by[tk].length - 1]).filter(Boolean));
      const feedRows = rows.filter((x) => MARKET_FEED.includes(x.ticker) && !latestIdx.has(x)).slice().reverse();
      const feed = feedRows.length ? `<ul class="cr-feed">${feedRows.map(feedItem).join("")}</ul>${feedRows.length > FEED_FIRST ? `<div class="cr-more-row"><button type="button" class="cr-more" data-act="more" data-shown="${FEED_FIRST}" data-total="${feedRows.length}">Show more</button><button type="button" class="cr-fewer" data-act="fewer" hidden>Show fewer</button></div>` : ""}` : "";
      const c = CJ[sel];
      const chips = styleChips(c), topics = topicChips(c, chips);
      const chipsHtml = chips.length ? `<div class="cr-chips">${chips.map((x) => `<span class="cr-chip">${esc(x)}</span>`).join("")}</div>` : "";
      const stocks = top.length ? `<div class="cr-stocks">${top.map((s) => card(s.tk, s.xs, "stock")).join("")}</div>` : `<p class="cr-note">No stock calls in this date range.</p>`;
      const spkLine = `<p class="cr-spk" id="cr-spk"><b>${rows.length}</b> host call${rows.length === 1 ? "" : "s"} counted · <b>${guests.length}</b> guest call${guests.length === 1 ? "" : "s"} · <b>${nOther}</b> unclear or clip <span>(guest, unclear and clip calls are not counted in this creator's stats)</span></p>`;
      root.innerHTML = pick + `<h2 class="cr-title">${esc(sel)} <span>${esc(range)}</span></h2>${spkLine}
        <div class="cr-a">
          <div class="cr-col cr-left">
          <section class="cr-card" id="cr-bio" hidden><h3>Who they are</h3><p class="cr-bio-text"></p>${chipsHtml}
            <button type="button" class="cr-src-btn" aria-expanded="false" aria-controls="cr-src-list">Sources</button><ul class="cr-src-list" id="cr-src-list" hidden></ul></section>
          ${topics.length ? `<section class="cr-card cr-topics-card" id="cr-topics"><h3>What they talk about</h3><div class="cr-topics">${topics.map((x) => `<span class="cr-topic">${esc(x)}</span>`).join("")}</div></section>` : ""}
          <section class="cr-card" id="cr-stocks"><h3>Stocks they talk about most</h3>${stocks}</section>
          </div>
          <div class="cr-col cr-right">
          <section class="cr-card" id="cr-market"><h3>Their market view</h3>${market}</section>
          ${feed ? `<section class="cr-card" id="cr-feed"><h3>Recent market takes</h3>${feed}</section>` : ""}
          ${guestSection(sel, guests)}
          </div>
        </div>`;
      last = { ch: sel };
      fillBio(sel);
    }
    const s = $("cr-creator");
    if (s) s.addEventListener("change", () => {
      if (!s.value) return;
      const p = new URLSearchParams(location.hash.slice(1)); p.set("tab", "creators"); p.set("c", s.value);
      location.hash = p.toString().replace(/%2C/g, ",");
    });
  }
  /* ---- Inc 12.3 tile tooltip (one shared element on document.body) ---- */
  function ensureTip() {
    let tip = $("cr-tile-tip");
    if (tip) return tip;
    tip = document.createElement("div");
    tip.id = "cr-tile-tip";
    tip.className = "cr-tile-tip";
    tip.setAttribute("role", "tooltip");
    tip.hidden = true;
    document.body.appendChild(tip);
    return tip;
  }
  function hideTip() {
    const tip = $("cr-tile-tip");
    if (tip) tip.hidden = true;
  }
  function mentionFromTile(tile) {
    const tk = tile && tile.dataset ? tile.dataset.tk : "";
    const idx = Number(tile && tile.dataset ? tile.dataset.idx : NaN);
    const xs = cardMentions[tk];
    return xs && xs[idx] ? { x: xs[idx], xs, idx, tk } : null;
  }
  function placeTip(tile, tip) {
    tip.style.visibility = "hidden";
    tip.style.top = "0px";
    tip.style.left = "0px";
    const r = tile.getBoundingClientRect(), tr = tip.getBoundingClientRect(), gap = 8, pad = 8;
    const vw = window.innerWidth, vh = window.innerHeight;
    let top = r.top - tr.height - gap;
    if (top < pad) top = r.bottom + gap;
    if (top + tr.height > vh - pad) top = Math.max(pad, vh - pad - tr.height);
    let left = r.left + r.width / 2 - tr.width / 2;
    left = Math.max(pad, Math.min(left, vw - pad - tr.width));
    tip.style.top = `${Math.round(top)}px`;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.visibility = "visible";
  }
  function showTip(tile) {
    const found = mentionFromTile(tile);
    if (!found) return;
    const tip = ensureTip(), x = found.x;
    tip.innerHTML = `<div class="cr-tile-tip-h">${esc(fmtD(x.date))} ${badge(x.sentiment)}</div><div class="cr-tile-tip-s">${esc(x.summary || "No summary stored")}</div>`;
    tip.hidden = false;
    placeTip(tile, tip);
  }
  function tileFromEvent(e) {
    return e.target && e.target.closest ? e.target.closest("#cr-root .cr-tile") : null;
  }
  function relatedTile(e) {
    return e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest("#cr-root .cr-tile") : null;
  }
  document.addEventListener("pointerover", (e) => { const tile = tileFromEvent(e); if (tile) showTip(tile); });
  document.addEventListener("focusin", (e) => { const tile = tileFromEvent(e); if (tile) showTip(tile); });
  document.addEventListener("pointerout", (e) => { if (tileFromEvent(e) && !relatedTile(e)) hideTip(); });
  document.addEventListener("focusout", (e) => { if (tileFromEvent(e) && !relatedTile(e)) hideTip(); });
  document.addEventListener("scroll", hideTip, true);
  ensureTip();

  function selectTile(tile) {
    const found = mentionFromTile(tile);
    if (!found) return;
    const { x, xs, idx } = found;
    const item = tile.closest(".cr-item"); if (!item) return;
    const stripEl = tile.closest(".cr-strip") || item.querySelector(".cr-strip");
    if (stripEl) stripEl.querySelectorAll(".cr-tile").forEach((t) => {
      const on = t === tile;
      t.classList.toggle("is-active", on);
      t.setAttribute("aria-pressed", on ? "true" : "false");
    });
    const k = item.querySelector(".cr-k");
    if (k) {
      const latest = idx === xs.length - 1;
      k.innerHTML = latest
        ? `Latest · ${esc(fmtD(x.date))} ${badge(x.sentiment)}`
        : `${esc(fmtD(x.date))} ${badge(x.sentiment)} <span class="cr-pos">· ${idx + 1} of ${xs.length}</span>`;
    }
    const take = item.querySelector(".cr-take");
    if (take) {
      take.setAttribute("aria-expanded", "false");
      take.title = x.summary || "";
      take.textContent = x.summary || "No summary stored";
    }
    const f = item.querySelector(".cr-f");
    if (f) f.innerHTML = watch(x);
  }

  /* one delegated handler: tile select, take expand/collapse, and the Sources list (buttons, so Enter/Space work) */
  document.addEventListener("click", (e) => {
    const tile = e.target.closest && e.target.closest("#cr-root .cr-tile");
    if (tile) { selectTile(tile); return; }
    const m = e.target.closest && e.target.closest("#cr-root .cr-more, #cr-root .cr-fewer");
    if (m) {
      const items = [...document.querySelectorAll("#cr-feed .cr-feed-i")];
      const more = document.querySelector("#cr-root .cr-more"), fewer = document.querySelector("#cr-root .cr-fewer");
      const shown = Number((more && more.dataset.shown) || FEED_FIRST);
      const next = m.dataset.act === "fewer" ? FEED_FIRST : Math.min(items.length, shown + FEED_STEP);
      items.forEach((li, i) => { li.hidden = i >= next; });
      if (more) { more.dataset.shown = String(next); more.hidden = next >= items.length; }
      if (fewer) fewer.hidden = next <= FEED_FIRST;
      return;
    }
    const b = e.target.closest && e.target.closest("#cr-root .cr-take, #cr-root .cr-src-btn"); if (!b) return;
    const open = b.getAttribute("aria-expanded") !== "true";
    b.setAttribute("aria-expanded", String(open));
    if (b.classList.contains("cr-src-btn")) { const l = $("cr-src-list"); if (l) l.hidden = !open; }
  });
  window.CreatorsPage = { render, biosReady, creatorsReady };
})();
