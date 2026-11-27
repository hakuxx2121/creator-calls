/* Data paths (relative, so the site works under a GitHub Pages subpath). Static snapshot. */
window.DASHBOARD_CONFIG = {
  dataUrl: "./data/mentions.json",
  scoresUrl: "./data/scores.json",
  insightsUrl: "./data/insights.json",
  pricesUrl: "./data/prices.json",
  holdings: [],  // public build: empty by default; visitors add their own (saved in their browser only)
  // I8-CANDLE-01: candle colors (close vs open; 50% body fill).
  candles: {
    upBody: "rgba(76,175,80,0.5)",
    downBody: "rgba(255,255,255,0.5)",
    upBorder: "#4CAF50",
    downBorder: "#FFFFFF",
    upWick: "#4CAF50",
    downWick: "#FFFFFF"
  },
  // I9-COLOR-01: bullish green and bearish white, matching the candles.
  // Gain/loss colors stay separate and are not taken from these values.
  sentiment: {
    bullish: "#4CAF50",
    bearish: "#FFFFFF",
    bearishOutline: "#0e1117",
    mixed: "#e0b34c",
    neutral: "#8a94a6",
    unknown: "#5f6a7d"
  }
};
