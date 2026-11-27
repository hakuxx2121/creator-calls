/* Inc 14: speaker tagging helpers.
   mentions.json rows carry speaker host|guest|unclear|clip, guest_name?, joint_with?.
   Stats count host rows only (missing speaker = host). joint_with holding another video id = the same
   broadcast on two channels: counted once per host channel, and once in cross-creator totals. */
(function (root) {
  "use strict";
  const KINDS = ["host", "guest", "unclear", "clip"];
  function norm(s) {
    const v = String(s == null ? "" : s).trim().toLowerCase();
    if (!v) return "host";
    return KINDS.includes(v) ? v : "unclear";
  }
  const kind = (r) => norm(r && r.speaker);
  const isHost = (r) => kind(r) === "host";
  const VID = /^[A-Za-z0-9_-]{11}$/;
  // joint_with is either another video id (same broadcast on two channels) or a co-host's name.
  const jointVideo = (r) => { const j = String((r && r.joint_with) || "").trim(); return VID.test(j) && j !== r.video_id ? j : ""; };
  // key for "the same call": same ticker in the same broadcast, whichever channel posted it
  function callKey(r, perChannel) {
    const j = jointVideo(r);
    const vids = j ? [r.video_id, j].sort().join("+") : String(r.video_id || "");
    return `${perChannel ? r.channel + "|" : ""}${vids}|${r.ticker}|${r.t == null || j ? "" : r.t}`;
  }
  // keep the first row per broadcast+ticker (cross-creator) or per channel+broadcast+ticker (per host)
  function dedupeJoint(rows, perChannel) {
    const seen = new Set(), out = [];
    rows.forEach((r) => {
      if (!jointVideo(r)) { out.push(r); return; }
      const k = callKey(r, perChannel);
      if (seen.has(k)) return;
      seen.add(k); out.push(r);
    });
    return out;
  }
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const TAG_TITLE = { guest: "Guest on this channel: not counted in the creator's stats", clip: "Clip of someone else: not counted in the creator's stats", unclear: "Speaker unclear: not counted in the creator's stats" };
  function tagHtml(r) {
    const k = kind(r);
    if (k === "host") return "";
    const name = k === "guest" && r.guest_name ? `: ${r.guest_name}` : "";
    return ` <span class="spk-tag spk-${k}" title="${esc(TAG_TITLE[k] + (name ? ` (${r.guest_name})` : ""))}">${k}</span>`;
  }
  root.SpeakerTags = { norm, kind, isHost, jointVideo, callKey, dedupeJoint, tagHtml };
})(typeof window !== "undefined" ? window : globalThis);
