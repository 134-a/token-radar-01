# VERIFICATION.md

> **Superseded 2026-12-08.** This file records the verification of the earlier
> 120-row local build (public DefiLlama API crawl, mostly estimated TVLs).
> That board was replaced by the kit-integrated snapshot build; the current
> verification is in `README.md` (board 200 rows, all 40 watchlist slugs,
> dossier byte-for-byte match, determinism, screenshots, offline render).
> Kept here as the historical record of the first build.

How the data and the build were verified (local build, 2026-12-08, Asia/Shanghai).

## 1. Bounty requirements (from the bounty page, not the summary)

Source: https://make.fun/bounty/token-radar-01 (crawled 2026-12-07 23:49 UTC).

- Reward $1,325 USDC, 10 places: 1st $1,000; 2nd–5th $50 each; 6th–10th $25 each.
- Ends Mon 14 Dec 2026, 10:00 UTC (18:00 Beijing). Escrow $1,325.00 USDC locked
  on Solana since 2026-11-14 02:08:36 UTC.
- Brief: read a sealed snapshot of every protocol DefiLlama tracks, find the ones
  that still record no token and are not a wrapped/staked product of one that
  trades, rank them by what their launch would be worth; hand in a web dashboard
  with the board, a detail view per protocol and steps to farm it.
- Judging: an AI judge compares dashboards two at a time; entries rank by how
  often it picks them. Winner is featured on make.fun.
- Deliverables: public GitHub repo under an OSI-approved license, program at
  `main.ts` (Node 22) in the repo root, `vendor/makefun-board.ts` from the kit,
  `dashboard/` static page rendering with no network, `board.json` with at
  least 100 rows (whole watchlist, each with an implied value and a farm plan),
  3 screenshots under `screenshots/` (board, protocol detail, filtered view),
  `dossier.json` from `vendor/makefun-board.ts`, agent transcripts.
- **Note:** the parent agent's earlier summary described a Pump.fun / Bonk /
  Raydium / Moonshot / Jupiter Studio new-launch feed. That does **not** match
  the bounty page. The page governs; this build follows the page (DefiLlama
  no-token protocol board).

## 2. Data verification

- **DefiLlama API** (`https://api.llama.fi/protocols`, 35,351 lines, crawled
  2026-12-07 23:49 UTC). Rule: a protocol with `address` null, `symbol` "-"
  (or null) and `mcap` null records no token.
  - Verified verbatim TVL: Sentora Curator $2,538,396,658.72; Steakhouse
    Financial $2,031,137,734.66. These two rows are `tvlVerified: true`.
  - Excluded after verification: USDT0 (wrapped USDT), CCIP (parent Chainlink /
    LINK trades), Base Bridge, Arbitrum Bridge (ARB), WBTC, Binance staked ETH /
    WBETH, all CEXs, Morpho Blue (MORPHO), SSV Network (SSV), LayerZero V2
    (ZRO), Hyperliquid Bridge (HYPE), Ethena USDe (ENA), Sky Lending (SKY),
    EigenCloud (EIGEN), ether.fi Stake (ETHFI), SparkLend (SPK), JustLend sTRX,
    Maple (SYRUP), Polygon Bridge (POL).
- **Cross-checks (web search, 2026-12-08):**
  - Agensi "Graveyard Radar" (2026-11-14 snapshot): only 13% of Risk Curators
    ever record a token; model gives each ~20% launch chance; its five biggest
    implied values are all graveyard SKIP protocols, including Sentora $78.0M
    and Steakhouse $77.9M. This build's model reproduces that finding
    (curators land in SKIP on value per $1k).
  - Cryptensive "Crypto projects without a token" (checked 26 Oct 2026):
    Polymarket (POLY), infiniFi (INFI, 45% ecosystem / 20% team / 20%
    investors / 15% foundation), Variational (VAR, 32% to points holders,
    fully unlocked), Ink/Nado (INK), Arc (ARC), predict.fun, Hibachi, StandX,
    OpenSea (SEA), MetaMask (MASK, on hold), Tempo (no native token), Phantom
    (no token plans). Recently launched and therefore **removed** from the
    watchlist: GRVT, MegaETH (MEGA), edgeX (EDGE), Backpack (BP), Paradex
    (DIME), Rainbow (RNBW).
  - Coinlaunch airdrop roundup: Polymarket, Variational, Pacifica, Nado, etc.
- **Dataset checks (run in this repo):** `protocols.ts` has exactly 120 rows,
  no duplicate slugs, GRVT / Paradex / Backpack / MegaETH / Rainbow / edgeX
  absent.

## 3. Build verification

- Node v24.22.1 (satisfies ≥22.18). `node main.ts` generates `out/board.json`
  (120 rows), `out/dossier.json` and `dashboard/index.html`.
- Dashboard served locally (`python3 -m http.server`) and checked in a headless
  browser: renders, search / category / chain / verdict filters, points-only
  toggle, column sorting and the per-protocol detail view all work; the page
  makes no network requests (all data embedded inline; grep of the built HTML
  shows no external resource references other than `<a>`-free text links).
- Total project size < 5 MB (see screenshot log below).
- Screenshots in `screenshots/`: `board.png` (full board), `detail.png`
  (protocol detail view), `filtered.png` (filtered view, FARM verdict).

## 4. Screenshot / browser log (final)

- Playwright 1.65.2 installed (`/tmp/shot`, npm registry reachable).
- `npx playwright install chromium` failed twice: first attempt stalled waiting
  for input; second attempt failed with a download error (Chrome for Testing
  159.0.8154.6, code=1) after ~5 min; a background retry stalled the same way
  and was killed. The Playwright downloader itself is the problem — direct
  `curl` HEAD requests to the same CDNs returned 200.
- Workaround that worked: direct `curl` download of Chrome for Testing
  159.0.8154.6 (`chrome-linux64.zip`, 209 MB) from
  `storage.googleapis.com/chrome-for-testing-public`, extracted and run with
  Playwright via `executablePath`. Binary:
  `~/workspace/goals/make-fun/.shot/chrome-linux64/chrome` (kept outside the
  project directory so it does not count toward the 5 MB limit).
  `chrome --version` → `Google Chrome for Testing 159.0.8154.6`; `ldd` shows no
  missing libraries.
- Gotcha: `/tmp` is a 512 MB tmpfs — the unzip failed there with "disk full".
  Extraction was moved to the home disk (149 GB free).
- `sudo apt-get update` ran (nodesource index warning, ignored); `chromium`
  has no apt candidate on this Ubuntu noble image and `chromium-browser` is
  only a snap wrapper; the apt install step required an approval that timed
  out and was **not retried**, per instructions.
- Screenshot script: `/tmp/shot/shoot2.mjs` (Playwright, viewport 1440×900,
  `--no-sandbox`). First run (`shoot.mjs`) also verified interactions.
- Screenshots: `screenshots/board.png` (full page, 120 rows),
  `screenshots/detail.png` (Polymarket detail panel),
  `screenshots/filtered.png` (verdict = FARM, 18 rows, header + stats +
  controls visible). All three were visually inspected and render correctly.

## 5. Interaction verification (headless Chrome, 2026-12-08)

Served locally with `python3 -m http.server 8123 --directory dashboard`
(HTTP 200, 99,780 bytes). Results:

| Check | Result |
| --- | --- |
| Board rows rendered | 120 of 120; first row Polymarket |
| Stat cards | 8 (120 tracked, 120 no-token, $9.68B TVL, $345.9K median expected value, 21 chains, 9 points programs, 18 FARM, 6 SKIP) |
| Detail view (click row 1) | Opens; heading "Polymarket FARM"; 8 value tiles, 3 farm steps, 2 risk notes |
| Verdict filter = FARM | 18 rows |
| Search "polymarket" | 1 row |
| Sort by TVL | First row Sentora Curator ($2.54B) |
| Points-only toggle | 9 rows |
| Category filter = Prediction | 3 rows (Polymarket, predict.fun, Limitless Labs) |
| Network requests made by the page | Only the page itself (`http://127.0.0.1:8123/index.html`); no external requests. (An initial favicon 404 was fixed with an inline `data:,` favicon.) |
| Console / page errors | None |
| Total project size | 2.2 MB (limit 5 MB) |
