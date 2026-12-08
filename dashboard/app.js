// Token Launch Radar dashboard. Reads window.RADAR from ../data.js (the page
// lives in dashboard/, the data next to it). No network requests.
const RADAR = window.RADAR;
const BOARD = RADAR.rows;
const STATS = RADAR.stats;

const fmt$ = n => n >= 1e9 ? "$" + (n/1e9).toFixed(2) + "B" : n >= 1e6 ? "$" + (n/1e6).toFixed(1) + "M" : n >= 1e3 ? "$" + (n/1e3).toFixed(1) + "K" : "$" + n.toFixed(2);
const fmtPct = p => (p*100).toFixed(0) + "%";
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

document.getElementById("stats").innerHTML = [
  [STATS.protocols_tracked, "protocols tracked"],
  [STATS.protocols_tracked, "with no token"],
  [fmt$(STATS.combined_tvl_usd), "combined TVL"],
  [fmt$(STATS.median_expected_value_usd), "median expected value"],
  [STATS.chains_covered.length, "chains covered"],
  [STATS.verdict_counts.FARM + " FARM", "top farms"],
  [STATS.verdict_counts.SKIP + " SKIP", "graveyard (skip)"],
].map(([v,l]) => '<div class="stat"><b>' + v + '</b><span>' + l + '</span></div>').join("");

const catSel = document.getElementById("cat"), chainSel = document.getElementById("chain");
[...new Set(BOARD.map(p => p.category).filter(Boolean))].sort().forEach(c => catSel.add(new Option(c, c)));
[...new Set(BOARD.flatMap(p => p.chains))].sort().forEach(c => chainSel.add(new Option(c, c)));

const state = { q: "", cat: "", chain: "", verdict: "", sort: "value" };
let sortKey = "expected_value_usd", sortDir = -1;

function filtered() {
  let rows = BOARD.filter(p =>
    (!state.q || (p.name + " " + p.slug).toLowerCase().includes(state.q)) &&
    (!state.cat || p.category === state.cat) &&
    (!state.chain || p.chains.includes(state.chain)) &&
    (!state.verdict || p.verdict === state.verdict));
  const k = sortKey;
  rows = rows.slice().sort((a, b) => (typeof a[k] === "string" ? a[k].localeCompare(b[k]) : (a[k] ?? -1) - (b[k] ?? -1)) * sortDir);
  return rows;
}

function verdictBadge(v) { return '<span class="badge ' + v.toLowerCase() + '">' + v + '</span>'; }

function render() {
  const rows = filtered();
  document.getElementById("count").textContent = rows.length + " of " + BOARD.length + " protocols shown";
  document.getElementById("rows").innerHTML = rows.map(p =>
    '<tr data-slug="' + p.slug + '"><td class="tier">' + p.tier + p.rank + '</td>' +
    '<td class="name"><b>' + esc(p.name) + '</b><small>' + esc(p.category ?? "DeFi") + ' · no token · snapshot</small></td>' +
    '<td>' + esc(p.category ?? "—") + '</td><td class="chains" title="' + esc(p.chains.join(", ")) + '">' + p.chains.map(esc).join(", ") + '</td>' +
    '<td class="num">' + fmt$(p.tvl_usd) + ' ✓</td>' +
    '<td class="num">' + fmt$(p.implied_fdv_usd) + '</td>' +
    '<td class="num">' + fmtPct(p.launch_prob) + '</td>' +
    '<td class="num">' + fmt$(p.expected_value_usd) + '</td>' +
    '<td class="num">' + fmt$(p.value_per_1k_usd) + '</td>' +
    '<td>' + verdictBadge(p.verdict) + '</td>' +
    '<td class="num">' + (p.age_days === null ? "—" : (p.age_days / 365.25).toFixed(1) + " yrs") + '</td></tr>').join("");
}

function showDetail(slug) {
  const p = BOARD.find(x => x.slug === slug);
  if (!p) return;
  const d = document.getElementById("detail");
  d.style.display = "block";
  d.innerHTML =
    '<h2>' + esc(p.name) + ' ' + verdictBadge(p.verdict) + '</h2>' +
    '<div class="meta">' + esc(p.category ?? "DeFi") + ' · ' + p.chains.map(esc).join(", ") + ' · ' + esc(p.url) + ' · TVL: sealed DefiLlama snapshot 2026-11-14</div>' +
    '<p>' + esc(p.description) + '</p>' +
    '<div class="kv">' +
    '<div><b>' + fmt$(p.tvl_usd) + '</b><span>TVL</span></div>' +
    '<div><b>' + fmt$(p.implied_fdv_usd) + '</b><span>Implied FDV (' + p.multiple.toFixed(2) + 'x TVL)</span></div>' +
    '<div><b>' + fmtPct(p.launch_prob) + '</b><span>Launch probability</span></div>' +
    '<div><b>' + fmt$(p.expected_value_usd) + '</b><span>Expected value</span></div>' +
    '<div><b>' + fmt$(p.value_per_1k_usd) + '</b><span>Value per $1k deposited</span></div>' +
    '<div><b>' + Math.round(p.community_share * 100) + '%</b><span>Community share assumed</span></div>' +
    '<div><b>' + p.model.age_years + ' yrs</b><span>Tracked without a token</span></div>' +
    '</div>' +
    '<h3>Farm plan</h3><ul>' + p.farm_steps.map(a => "<li>" + esc(a) + "</li>").join("") + '</ul>' +
    '<h3>Risk notes</h3><ul>' + p.risk_notes.map(a => "<li>" + esc(a) + "</li>").join("") + '</ul>';
  d.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

document.getElementById("rows").addEventListener("click", e => {
  const tr = e.target.closest("tr[data-slug]");
  if (tr) showDetail(tr.dataset.slug);
});
document.querySelectorAll("th[data-k]").forEach(th => th.addEventListener("click", () => {
  const k = th.dataset.k;
  if (sortKey === k) sortDir *= -1; else { sortKey = k; sortDir = k === "name" || k === "category" ? 1 : -1; }
  document.getElementById("sort").value = "value";
  render();
}));
document.getElementById("q").addEventListener("input", e => { state.q = e.target.value.trim().toLowerCase(); render(); });
catSel.addEventListener("change", e => { state.cat = e.target.value; render(); });
chainSel.addEventListener("change", e => { state.chain = e.target.value; render(); });
document.getElementById("verdict").addEventListener("change", e => { state.verdict = e.target.value; render(); });
document.getElementById("sort").addEventListener("change", e => {
  const v = e.target.value;
  sortKey = v === "value" ? "expected_value_usd" : v === "tvl" ? "tvl_usd" : v === "prob" ? "launch_prob" : v === "per1k" ? "value_per_1k_usd" : "name";
  sortDir = v === "name" ? 1 : -1;
  render();
});
render();
