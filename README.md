# Token Launch Radar

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/134-a/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/134-a/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)

**Bounty:** make.fun `token-radar-01` — "Build the best token launch radar".
Prize $1,325 USDC (10 places: 1st $1,000, 2nd–5th $50, 6th–10th $25). Entry closes
**Mon 14 Dec 2026, 10:00 UTC** (18:00 Beijing).

## What this is

A sealed snapshot of every protocol DefiLlama tracks, filtered to the ones that
still record **no token** and are **not a wrapped or staked product of one that
trades** — then ranked by what their launch would be worth. The dashboard shows
the board, a detail view for every protocol, and a concrete farm plan per
protocol. An AI judge compares dashboards two at a time; entries rank by how
often the judge picks them.

## How to run

```bash
# Local run against the unpacked kit snapshot:
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../.kit-token-radar-01/token-radar-01-kit/input/snapshot.json
# then serve the output and open http://127.0.0.1:8000/dashboard/index.html
python3 -m http.server 8000 --directory out
```

Requires **Node.js 22.18+** (type-stripping only — no build step, no dependencies).
The grader runs the same program with the snapshot mounted at `/input` and the
output at `/output`, so the defaults are `--input /input` and
`MAKEFUN_OUTPUT_DIR=/output`. The dashboard is three static files
(`dashboard/index.html`, `app.css`, `app.js`) plus the data `main.ts` writes to
`data.js`. **It makes no network requests at runtime.**

## Method

All inputs come from the sealed snapshot only — TVL, 7-day TVL change, age
without a token, category and chains. No protocol name is ever special-cased,
and no points program, token announcement or community split is claimed: the
snapshot carries none of those fields.

1. **No-token rule.** A protocol counts as tokenless when DefiLlama records no
   market cap, no CoinGecko id and no symbol for it. CEXs and versioned pools
   (a name ending in a release, e.g. "V2") are excluded: a versioned pool is a
   pool of another protocol, not a protocol of its own.
2. **The board.** All 40 watchlist protocols, plus the 160 pre-token protocols
   below the $50M floor with the largest TVL — 200 rows. (The snapshot holds
   342 pre-token protocols; 186 are rankable below the floor.)
3. **Implied FDV.** `TVL × category multiple × growth multiplier`. Multiples
   (implied FDV / TVL): Prediction 2–4x, Derivatives 1.5–3x, DEX 0.8–1.5x,
   Lending 0.5–1x, RWA 0.3–0.8x, Bridge 1–2x, Yield 0.5–1.2x,
   Risk Curators 0.2–0.5x, Liquid Staking 0.3–0.8x, NFT 0.5–1x,
   Privacy 0.5–1.5x, Insurance 0.5–1x, Options 1–2x, Stablecoin 0.3–0.8x,
   Restaking 0.3–0.8x; anything else 0.5–1x. The model uses the range
   midpoint. The growth multiplier is `1 + clamped 7-day change × 0.5`, the
   change clamped to −60%…+120%.
4. **Launch probability.** Base by category (Risk Curators 0.20, Prediction
   0.55, Derivatives 0.60, DEX 0.40, Lending 0.35, RWA 0.30, Bridge 0.45,
   Yield 0.40, Liquid Staking 0.35, NFT 0.30, Privacy 0.30, Insurance 0.25,
   Options 0.45, Stablecoin 0.30, Restaking 0.35), × age factor
   `(1 − min(0.45, ageYears × 0.04))`, clamped to 0.05–0.90.
5. **Expected value.** `implied FDV × community share × launch probability`.
   Community share is a uniform 10%: the snapshot carries no per-protocol
   split. The board's `implied_value_usd` is this expected value, rounded.
6. **Value per $1k.** `expected value / TVL × 1000` — the fair comparison across
   protocols of very different size.
7. **Verdict.** SKIP if launch probability < 0.22 or value per $1k < $0.50;
   FARM if value per $1k ≥ $5 and launch probability ≥ 0.45; otherwise WATCH.
   Tier: S = top 10 by expected value, A = 11–30, B = 31–70, C = 71–200.

The model deliberately sends the biggest TVL names to SKIP: risk curators
(Steakhouse Financial, Gauntlet, Veda) hold billions in TVL but only ~20% of
curators ever record a token, so their expected value per dollar deposited is
tiny. The best farms are small, young derivatives and prediction markets —
Decibel, Apex Omni and Phoenix Perp top the board on value per $1k
($121–$158 per $1k deposited), and Predict.fun is first on that measure at
$157.72.

## Data honesty

- Snapshot date: **2026-11-14**. Source: DefiLlama `https://api.llama.fi/protocols`
  fetched 2026-11-14T01:18:33Z, as sealed in the make.fun kit. 758 protocols,
  40 on the watchlist, $50M floor.
- Every row's TVL is the snapshot's **verbatim** figure. The board covers all
  40 watchlist protocols and the 160 largest rankable pre-token protocols below
  the floor. Verdicts: FARM 9, WATCH 145, SKIP 46. Combined TVL $16.19B across
  114 chains and 33 categories; median expected value $537,178.
- Implied FDV, launch probability and expected value are **model outputs**, not
  market facts. This is not financial advice.
- The kit was unpacked to `~/workspace/goals/make-fun/.kit-token-radar-01/`
  (outside this repository). All 20 files in its `kit.json` manifest verified
  against sha256 and size, including `input/snapshot.json`
  (`42a71213519479f3a180cc5010cbbf6bd18a2447fa0ad29e4c5122b6c9184393`).
- The earlier 120-row local build (public DefiLlama API crawl, mostly estimated
  TVLs) was replaced by this snapshot build on 2026-12-08; its files are backed
  up outside the repository. Only 12 of its 120 slugs appear in the snapshot at
  all, and 4 of those (PumpBTC, LayerBank, Ekubo, Concrete) record a token in
  the snapshot and are correctly excluded.

## Verification (2026-12-08, Asia/Shanghai)

- Board: 200 rows, ranks exactly 1–200, `implied_value_usd` non-increasing,
  all 40 watchlist slugs covered, every farm plan 6 steps of 20–600 characters
  with cost and time.
- `dossier.json` (636,932 bytes, ≤1.5 MiB) matches
  `buildDossier('/output', { text_max_bytes: 65536 })` **byte for byte**
  (rebuilt independently and compared); dossier text 12,032 bytes ≤ 65,536.
- Determinism: two fresh runs write byte-identical `board.json`, `data.js`
  and `dossier.json`.
- Screenshots: 3 files, each 1440×900 and ≤512 KiB (board 143,672 B, detail
  161,660 B, filtered 162,586 B).
- Dashboard renders offline: 200 rows, FARM filter shows 9 rows, and the only
  network requests are the local page, CSS, JS and data files.
- Project (excluding generated `out/`): 543,865 bytes, within the 5 MB
  `code.zip` limit. The kit tarball and the Chrome binary used for screenshots
  live outside this repository.

## Files

| File | What it is |
| --- | --- |
| `main.ts` | Single source of truth: snapshot → model → all outputs |
| `vendor/makefun-board.ts` | Kit's dossier library, copied byte for byte (see `vendor/README.md`) |
| `out/board.json` | 200 ranked rows with implied value and farm plan (generated) |
| `out/data.js` | Dashboard data for `out/dashboard/index.html` (generated) |
| `out/dossier.json` | Dossier written by `buildDossier` (generated) |
| `dashboard/index.html` | Dashboard shell (no network) |
| `dashboard/app.css`, `dashboard/app.js` | Dashboard style and logic |
| `screenshots/` | Board, detail view, filtered view (1440×900 each) |
| `VERIFICATION.md` | How the earlier local build was verified (superseded by this README) |
| `AUDIT-2026-12-08.md` | Audit of the earlier local build (historical) |

## License

MIT — see `LICENSE`.
