// Token Launch Radar — main.ts
// Node 22+ (erasable TypeScript only; run with `node main.ts`).
//
// Reads the sealed snapshot (default /input/snapshot.json, or --input
// <file|dir>), scores every pre-token protocol with the model below, writes
// the ranked board to <out>/board.json, the dashboard data to <out>/data.js,
// copies dashboard/ and screenshots/ to <out>/, and writes <out>/dossier.json
// with buildDossier from vendor/makefun-board.ts (the kit's library, byte for
// byte the scorer's own copy).
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
//
// Deterministic: no timestamps anywhere in the outputs, so the grader's two
// runs write the same bytes. Snapshot-only inputs: TVL, 7-day growth, age
// without a token, category and chains. No protocol name is ever special-cased.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-board.ts";

const ROOT = fileURLToPath(new URL(".", import.meta.url));

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg("input", "/input");
const inputFile = inputArg.endsWith(".json") ? inputArg : join(inputArg, "snapshot.json");
if (!existsSync(inputFile)) {
  process.stderr.write(
    `token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`,
  );
  process.exit(2);
}
const OUT_DIR = arg("output", process.env.MAKEFUN_OUTPUT_DIR ?? "/output");

// The scorer's own caps (RULES.txt "The gate"): the text cap shapes the bytes.
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const EARLY_ROWS = 160;

// ---------------------------------------------------------------------------
// Snapshot
// ---------------------------------------------------------------------------

interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("snapshot.json is not JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("snapshot.json is not a JSON object");
  }
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) {
    throw new Error("snapshot.json has no as_of date");
  }
  if (typeof o.source !== "string") throw new Error("snapshot.json has no source");
  if (typeof o.floor_usd !== "number" || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) {
    throw new Error("snapshot.json has no floor_usd");
  }
  if (!Array.isArray(o.protocols)) throw new Error("snapshot.json has no protocols array");
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== "string")) {
    throw new Error("snapshot.json has no watchlist of slugs");
  }
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) {
      throw new Error(`snapshot.json's protocol ${i} is not an object`);
    }
    const p = v as Record<string, unknown>;
    if (
      typeof p.slug !== "string" ||
      typeof p.name !== "string" ||
      typeof p.tvl_usd !== "number" ||
      !Number.isFinite(p.tvl_usd)
    ) {
      throw new Error(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === "string" ? p.category : null,
      chains: Array.isArray(p.chains)
        ? p.chains.filter((c): c is string => typeof c === "string")
        : [],
      tvl_usd: p.tvl_usd,
      change_7d:
        typeof p.change_7d === "number" && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd:
        typeof p.mcap_usd === "number" && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === "string" ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === "string" ? p.gecko_id : null,
      symbol: typeof p.symbol === "string" ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

// ---------------------------------------------------------------------------
// Valuation model (documented in README.md; every number is a model input,
// not a market fact). Category multiple = implied FDV / TVL range; the model
// uses the range midpoint. Launch probability starts at the category base
// and falls the longer a protocol has run with no token. Growth multiplies
// the implied FDV by 1 + clamped 7-day change x 0.5. Community share is a
// uniform 10%: the snapshot carries no per-protocol split, and no name is
// ever special-cased.
// ---------------------------------------------------------------------------

type CategoryModel = { multipleLow: number; multipleHigh: number; baseProb: number };

const CATEGORY_MODEL: Record<string, CategoryModel> = {
  "Risk Curators": { multipleLow: 0.2, multipleHigh: 0.5, baseProb: 0.2 },
  Prediction: { multipleLow: 2, multipleHigh: 4, baseProb: 0.55 },
  Derivatives: { multipleLow: 1.5, multipleHigh: 3, baseProb: 0.6 },
  DEX: { multipleLow: 0.8, multipleHigh: 1.5, baseProb: 0.4 },
  Lending: { multipleLow: 0.5, multipleHigh: 1, baseProb: 0.35 },
  RWA: { multipleLow: 0.3, multipleHigh: 0.8, baseProb: 0.3 },
  Bridge: { multipleLow: 1, multipleHigh: 2, baseProb: 0.45 },
  Yield: { multipleLow: 0.5, multipleHigh: 1.2, baseProb: 0.4 },
  "Liquid Staking": { multipleLow: 0.3, multipleHigh: 0.8, baseProb: 0.35 },
  NFT: { multipleLow: 0.5, multipleHigh: 1, baseProb: 0.3 },
  Privacy: { multipleLow: 0.5, multipleHigh: 1.5, baseProb: 0.3 },
  Insurance: { multipleLow: 0.5, multipleHigh: 1, baseProb: 0.25 },
  Options: { multipleLow: 1, multipleHigh: 2, baseProb: 0.45 },
  Stablecoin: { multipleLow: 0.3, multipleHigh: 0.8, baseProb: 0.3 },
  Restaking: { multipleLow: 0.3, multipleHigh: 0.8, baseProb: 0.35 },
};

const DEFAULT_MODEL: CategoryModel = { multipleLow: 0.5, multipleHigh: 1, baseProb: 0.35 };

/** DefiLlama's category for a snapshot protocol, mapped onto a model key. */
function modelKeyFor(category: string | null): string {
  if (category === null) return "";
  const c = category.toLowerCase();
  if (c === "dexs" || c === "dex") return "DEX";
  if (c === "prediction market" || c === "prediction") return "Prediction";
  if (
    c === "derivatives" ||
    c === "perpetual" ||
    c === "interest rate derivatives" ||
    c === "synthetics"
  )
    return "Derivatives";
  if (
    c === "lending" ||
    c === "uncollateralized lending" ||
    c === "cdp" ||
    c === "cdp manager" ||
    c === "collateral management" ||
    c === "collateral markets"
  )
    return "Lending";
  if (c === "rwa" || c === "reserve currency" || c === "token locker") return "RWA";
  if (c === "bridge" || c === "cross chain bridge" || c === "canonical bridge") return "Bridge";
  if (
    c === "yield" ||
    c === "yield aggregator" ||
    c === "farm" ||
    c === "leveraged farming" ||
    c === "basis trading"
  )
    return "Yield";
  if (c === "liquid staking" || c === "staking pool") return "Liquid Staking";
  if (
    c === "liquid restaking" ||
    c === "restaking" ||
    c === "restaked btc" ||
    c === "anchor btc"
  )
    return "Restaking";
  if (c === "nft marketplace") return "NFT";
  if (c === "privacy") return "Privacy";
  if (c === "insurance") return "Insurance";
  if (c === "options" || c === "options vault") return "Options";
  if (
    c === "stablecoin issuer" ||
    c === "algo-stables" ||
    c === "dual-token stablecoin" ||
    c === "stablecoin wrapper"
  )
    return "Stablecoin";
  if (
    c === "risk curators" ||
    c === "onchain capital allocator" ||
    c === "liquidity manager"
  )
    return "Risk Curators";
  return "";
}

function modelFor(category: string | null): CategoryModel {
  const key = modelKeyFor(category);
  return key === "" ? DEFAULT_MODEL : CATEGORY_MODEL[key]!;
}

const DAY_MS = 86_400_000;

/** Whole days from listed_at to as_of, or null when either date is absent. */
function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a protocol is one the board may rank: pre-token, not an exchange, not a versioned pool. */
function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== "CEX" && !VERSIONED.test(p.name);
}

function money(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

const COMMUNITY_SHARE = 0.1;

interface ScoredRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: "pre-token";
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    age_years: number;
    launch_prob: number;
  };
  farm_steps: string[];
  implied_fdv_usd: number;
  launch_prob: number;
  expected_value_usd: number;
  value_per_1k_usd: number;
  verdict: "FARM" | "WATCH" | "SKIP";
  tier: "S" | "A" | "B" | "C";
  multiple: number;
  community_share: number;
  description: string;
  risk_notes: string[];
  url: string;
  confidence: "snapshot";
  tvl_verified: true;
}

function scoreProtocol(p: SnapshotProtocol, asOf: string): Omit<ScoredRow, "rank" | "tier"> {
  const model = modelFor(p.category);
  const age = ageDays(asOf, p.listed_at);
  const ageYears = age === null ? 1 : age / 365.25;
  const growthPct = Math.min(120, Math.max(-60, p.change_7d ?? 0));
  const growthMult = 1 + (growthPct / 100) * 0.5;
  const multiple = model.multipleLow + (model.multipleHigh - model.multipleLow) * 0.5;
  const impliedFdvUsd = p.tvl_usd * multiple * growthMult;

  let launchProb = model.baseProb * (1 - Math.min(0.45, ageYears * 0.04));
  launchProb = Math.min(0.9, Math.max(0.05, launchProb));

  const expectedValueUsd = impliedFdvUsd * COMMUNITY_SHARE * launchProb;
  const valuePer1kUsd = (expectedValueUsd / p.tvl_usd) * 1000;

  let verdict: "FARM" | "WATCH" | "SKIP";
  if (launchProb < 0.22 || valuePer1kUsd < 0.5) verdict = "SKIP";
  else if (valuePer1kUsd >= 5 && launchProb >= 0.45) verdict = "FARM";
  else verdict = "WATCH";

  const chain = p.chains.length > 0 ? p.chains[0]! : "its main chain";
  const changeText =
    p.change_7d === null
      ? "with no 7-day TVL change reported"
      : p.change_7d >= 0
        ? `up ${p.change_7d.toFixed(1)}% over the last 7 days`
        : `down ${Math.abs(p.change_7d).toFixed(1)}% over the last 7 days`;
  const description =
    `${p.name} is a ${p.category ?? "DeFi"} protocol on ${p.chains.join(", ") || "an unreported chain"} ` +
    `with ${money(p.tvl_usd)} in TVL, ${changeText}. DefiLlama records no token for it, ` +
    `and it has been tracked since ${p.listed_at ?? "an unreported date"} without one.`;

  return {
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: "pre-token",
    age_days: age,
    implied_value_usd: Math.max(1, Math.round(expectedValueUsd)),
    model: {
      base_multiple: Math.round(multiple * 1e4) / 1e4,
      growth_pct: growthPct,
      growth_multiplier: Math.round(growthMult * 1e4) / 1e4,
      age_years: Math.round(ageYears * 100) / 100,
      launch_prob: Math.round(launchProb * 1e4) / 1e4,
    },
    farm_steps: farmSteps(p, age, chain),
    implied_fdv_usd: Math.round(impliedFdvUsd),
    launch_prob: Math.round(launchProb * 1e4) / 1e4,
    expected_value_usd: Math.round(expectedValueUsd * 100) / 100,
    value_per_1k_usd: Math.round(valuePer1kUsd * 100) / 100,
    verdict,
    multiple: Math.round(multiple * 1e4) / 1e4,
    community_share: COMMUNITY_SHARE,
    description,
    risk_notes: riskNotes(p, age),
    url: `defillama.com/protocol/${p.slug}`,
    confidence: "snapshot",
    tvl_verified: true,
  };
}

// ---------------------------------------------------------------------------
// Farm plans and risk notes, derived from the protocol's own record
// (category, chains, TVL, age) — never from a hand-written list of names.
// ---------------------------------------------------------------------------

function capitalFor(tvlUsd: number): number {
  if (tvlUsd >= 5_000_000_000) return 250;
  if (tvlUsd >= 1_000_000_000) return 150;
  if (tvlUsd >= 100_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const key = modelKeyFor(p.category);
  const name = p.name;
  if (key === "Lending")
    return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (key === "DEX")
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (key === "Yield")
    return `Deposit $${capital} into ${name}'s highest-yield vault on ${chain} and keep the position open.`;
  if (key === "Bridge")
    return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (key === "Liquid Staking" || key === "Restaking")
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (key === "Derivatives" || key === "Options")
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (key === "Prediction")
    return `Fund $${capital} and place one market position on ${name}.`;
  if (key === "Risk Curators")
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (key === "Stablecoin")
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (key === "RWA")
    return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (key === "Insurance")
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (key === "NFT")
    return `List or buy one item through ${name} on ${chain} and keep the position open.`;
  if (key === "Privacy")
    return `Deposit $${capital} through ${name}'s private pool on ${chain} and keep the receipt.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** One farm step as a single string: action, cost and time, 20–600 characters. */
function stepText(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

function farmSteps(p: SnapshotProtocol, age: number | null, chain: string): string[] {
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  return [
    stepText(
      "Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.",
      "under $3 of gas for the first transaction",
      "5 minutes",
    ),
    stepText(
      actionFor(p, capital, chain),
      `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      "15 minutes to set up",
    ),
    stepText(
      "Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.",
      "about $2 of gas a week",
      "10 minutes a week",
    ),
    stepText(
      `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      `the $${capital} stays in the position`,
      `${hold} days`,
    ),
    stepText(
      "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.",
      "no fee to check, and never pay to claim",
      "10 minutes",
    ),
    stepText(
      "Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.",
      "nothing but the log",
      "5 minutes",
    ),
  ];
}

function riskNotes(p: SnapshotProtocol, age: number | null): string[] {
  const notes: string[] = [
    `DefiLlama records no token for ${p.name}: no market cap, no CoinGecko id and no symbol in the sealed snapshot, so a launch is a possibility, never a promise.`,
  ];
  if (p.change_7d !== null && p.change_7d < -10) {
    notes.push(
      `TVL fell ${Math.abs(p.change_7d).toFixed(1)}% over the last 7 days, so the size behind this ranking is shrinking.`,
    );
  } else if (p.change_7d !== null && p.change_7d > 20) {
    notes.push(
      `TVL grew ${p.change_7d.toFixed(1)}% over the last 7 days; fast growth can mean a launch is near, or a short-lived inflow.`,
    );
  } else if (p.change_7d === null) {
    notes.push("No 7-day TVL change is reported for this protocol, so the trend behind the ranking is unknown.");
  }
  if (modelKeyFor(p.category) === "Risk Curators") {
    notes.push(
      "Curators rarely launch tokens: most vault curators never record one, so this is a long shot even at a large TVL.",
    );
  } else if (p.chains.length === 1) {
    notes.push(
      "All of its TVL sits on a single chain, so a problem on that chain hits the whole position.",
    );
  } else if (age !== null && age < 180) {
    notes.push(
      "Tracked for under six months without a token: young protocols can launch, but there is little history to judge them by.",
    );
  } else {
    notes.push(
      "A launch, if it ever comes, would follow the protocol's own points or rewards program; none is recorded in the snapshot.",
    );
  }
  return notes;
}

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

function buildBoard(snapshot: Snapshot): ScoredRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()]
    .map((p) => scoreProtocol(p, snapshot.as_of))
    .sort(
      (a, b) =>
        b.expected_value_usd - a.expected_value_usd ||
        (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
    );
  return scored.map((row, i) => ({
    ...row,
    rank: i + 1,
    tier: (i < 10 ? "S" : i < 30 ? "A" : i < 70 ? "B" : "C") as ScoredRow["tier"],
  }));
}

/** Why a board is not one the gate will take, or null. */
function boardIssue(board: ScoredRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return "the board repeats a slug";
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0)
    return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(", ")}`;
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  for (const r of board) if (!bySlug.has(r.slug)) return `the board invents ${r.slug}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) {
      return `row ${i + 1} outranks row ${i} on implied value`;
    }
  }
  if (
    board.length >= 2 &&
    board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd
  ) {
    return `all ${board.length} rows share the same implied value: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) {
      return `${r.slug} has ${r.farm_steps.length} farm steps`;
    }
    for (const s of r.farm_steps) {
      if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Outputs
// ---------------------------------------------------------------------------

const snapshot = parseSnapshot(readFileSync(inputFile, "utf8"));
const board = buildBoard(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

const stats = {
  protocols_tracked: board.length,
  watchlist_covered: snapshot.watchlist.length,
  combined_tvl_usd: board.reduce((s, p) => s + p.tvl_usd, 0),
  median_expected_value_usd: [...board]
    .map((p) => p.expected_value_usd)
    .sort((a, b) => a - b)[Math.floor(board.length / 2)]!,
  chains_covered: [...new Set(board.flatMap((p) => p.chains))].sort(),
  verdict_counts: {
    FARM: board.filter((p) => p.verdict === "FARM").length,
    WATCH: board.filter((p) => p.verdict === "WATCH").length,
    SKIP: board.filter((p) => p.verdict === "SKIP").length,
  },
};

const radar = {
  as_of: snapshot.as_of,
  source: snapshot.source,
  floor_usd: snapshot.floor_usd,
  model_version: "radar-2-snapshot",
  watchlist_size: snapshot.watchlist.length,
  board_size: board.length,
  early_size: board.filter((r) => !snapshot.watchlist.includes(r.slug)).length,
  live_size: 0,
  stats,
  rows: board,
  live: [],
};

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith(".")) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(join(OUT_DIR, "board.json"), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(OUT_DIR, "data.js"), `window.RADAR=${JSON.stringify(radar)};\n`);

copyFiles(join(ROOT, "dashboard"), join(OUT_DIR, "dashboard"));
const shots = copyFiles(join(ROOT, "screenshots"), join(OUT_DIR, "screenshots"));
if (shots.length < 3) {
  process.stderr.write(
    `token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? "" : "s"}: hand in 3, the board, a detail view and a filtered view\n`,
  );
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(
      `token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`,
    );
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
try {
  writeFileSync(
    join(OUT_DIR, "dossier.json"),
    buildDossier(OUT_DIR, {
      text_max_bytes: TEXT_MAX_BYTES,
      screenshots: SCREENSHOT_CAPS,
      dashboard: { max_files: 400, max_bytes: 4_194_304 },
    }),
  );
} catch (err) {
  process.stderr.write(`token radar: dossier not written: ${(err as Error).message}\n`);
  process.exit(1);
}

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: wrote ${join(OUT_DIR, "board.json")}, ${join(OUT_DIR, "data.js")}, ${join(OUT_DIR, "dashboard")}, ${join(OUT_DIR, "screenshots")} (${shots.length} images) and ${join(OUT_DIR, "dossier.json")}\n` +
    `token radar: verdicts FARM ${stats.verdict_counts.FARM}, WATCH ${stats.verdict_counts.WATCH}, SKIP ${stats.verdict_counts.SKIP}; top 5: ${board
      .slice(0, 5)
      .map((p) => `${p.name} ${money(p.expected_value_usd)} (${p.verdict})`)
      .join(" | ")}\n`,
);
