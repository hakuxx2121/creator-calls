# Creator Calls

A static dashboard that tracks the stock calls finance YouTube creators make in their videos, and how those calls played out in the market afterward. It also has an "Inverse Cramer" tab that scores Jim Cramer's public posts on X against later price moves.

Built by Naman with his Grok Bot agents.

**Live site:** https://hakuxx2121.github.io/creator-calls/

## What's in it

- **Timeline:** each creator's bullish, bearish, and mixed calls on a ticker, plotted on a daily price chart, with hit rates at 1 and 5 trading days.
- **Creators:** each creator's style, topics, short transcript snippets, and public bio.
- **Inverse Cramer:** Jim Cramer's posts on X, with the price move after each one.
- **My holdings:** an optional filter. Tickers you add are saved only in your own browser (localStorage).

## Data notes

- **Snapshot.** The data is republished every night at about 2:45 AM ET, right after the overnight rebuild, so prices go through the most recent trading day's close. The header shows the exact "prices through" date.
- **Prices.** Prices are daily bars from Yahoo Finance, shown for information only.
- **Creator content.** Call summaries, quotes, and snippets link back to the original public YouTube videos. All rights to that content stay with the creators.
- **Not financial advice.** Nothing here is a trading recommendation, and past hit rates don't predict future results.

## Running it locally

It's plain HTML, CSS, and JavaScript with no build step. Serve the folder with any static server, for example `python3 -m http.server`, and open it in a browser.

Charts use [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) (Apache-2.0, see `vendor/lightweight-charts/`) and [Chart.js](https://www.chartjs.org/) (MIT).
