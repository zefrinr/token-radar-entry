// Token Launch Radar — valuation model.
//
// Idea: a protocol that records no token is priced like the tokens that already
// trade. From the sealed snapshot we take every live-token protocol (symbol and
// market cap recorded), compute its mcap/TVL multiple, winsorize the tails, and
// pool those multiples into economic families (allocators, trading venues,
// credit, yield, RWA/stable, infrastructure). A pre-token protocol inherits its
// family's median multiple, shrunk toward the global median when the family has
// few live comps, then adjusted for 7-day TVL momentum, how long it has operated
// with no token recorded, chain breadth, and a size-decay term (a $3B protocol
// does not launch at the same mcap/TVL as a $30M one). Nothing is hardcoded per
// protocol: rename every row and the ranking is unchanged.

export interface Protocol {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snapshot {
  as_of: string; source: string; floor_usd: number;
  protocols: Protocol[]; watchlist: string[];
}

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!raw || !Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error('snapshot: expected protocols[] and watchlist[]');
  }
  return raw;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[clamp(Math.floor(q * s.length), 0, s.length - 1)]!;
}

// Economic families: categories whose tokens are priced on the same cash flows.
const FAMILY: Record<string, string> = {
  'Risk Curators': 'Allocators', 'Onchain Capital Allocator': 'Allocators',
  'Yield Aggregator': 'Allocators', 'Liquidity Manager': 'Allocators',
  'CDP Manager': 'Allocators', 'Governance Incentives': 'Allocators',
  'Dexs': 'Trading venues', 'Derivatives': 'Trading venues', 'Basis Trading': 'Trading venues',
  'Options': 'Trading venues', 'Prediction Market': 'Trading venues', 'OTC Marketplace': 'Trading venues',
  'Interest Rate Derivatives': 'Trading venues',
  'Lending': 'Credit', 'CDP': 'Credit', 'Uncollateralized Lending': 'Credit',
  'Collateral Markets': 'Credit', 'Collateral Management': 'Credit', 'Insurance': 'Credit',
  'Yield': 'Yield', 'Farm': 'Yield', 'Leveraged Farming': 'Yield', 'Restaking': 'Yield',
  'Staking Pool': 'Yield', 'Liquid Staking': 'Yield', 'Liquid Restaking': 'Yield',
  'RWA': 'RWA & stable', 'CeDeFi': 'RWA & stable', 'Stablecoin Wrapper': 'RWA & stable',
  'Dual-Token Stablecoin': 'RWA & stable', 'Stablecoin Issuer': 'RWA & stable',
  'Payments': 'RWA & stable', 'Crypto Card Issuer': 'RWA & stable', 'Algo-Stables': 'RWA & stable',
  'Chain': 'Infrastructure', 'Privacy': 'Infrastructure', 'AI Agents': 'Infrastructure',
  'Decentralized AI': 'Infrastructure', 'Indexes': 'Infrastructure', 'Anchor BTC': 'Infrastructure',
  'Decentralized BTC': 'Infrastructure', 'Restaked BTC': 'Infrastructure',
  'Bridge': 'Infrastructure', 'Canonical Bridge': 'Infrastructure', 'Cross Chain Bridge': 'Infrastructure',
  'CEX': 'Trading venues', 'Launchpad': 'Trading venues', 'NFT Marketplace': 'Trading venues',
  'Token Locker': 'Infrastructure', 'DOR': 'Infrastructure',
};
const familyOf = (cat: string | null) => (cat && FAMILY[cat]) || 'Other';

// House exclusion logic, re-applied so the early radar only carries protocols
// that genuinely record no token of their own (not wrapped/staked/bridged
// products of a token that already trades, not a versioned redeploy).
const EXCLUDED_CATS = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge',
  'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX', 'Stablecoin Wrapper']);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

export function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}
function isCleanPreToken(p: Protocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category && EXCLUDED_CATS.has(p.category)) return false;
  if (VERSIONED.test(p.name) || WRAPPED_WORD.test(p.name) || EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

// ---- farm playbooks, keyed by category with a family fallback -------------
interface Play { act: string; cadence: string; risk: string; farmability: number }
const PLAYS: Record<string, Play> = {
  'Risk Curators': { act: 'deposit into the curator-managed vaults (not the underlying market directly) so the position is attributed to the curator, split across two vaults with different risk tiers', cadence: 'hold through at least two vault rebalance cycles and top up once a month', risk: 'vault strategy and curator counterparty risk; yield can compress fast when incentives rotate', farmability: 62 },
  'Onchain Capital Allocator': { act: 'supply to the allocator vaults and keep the receipt token in the same wallet; try a second strategy sleeve so the wallet shows breadth, not one static deposit', cadence: 'rebalance monthly and add a small deposit after each new strategy launch', risk: 'strategy contracts stack on underlying protocols, so a failure underneath still reaches you', farmability: 70 },
  'Lending': { act: 'supply a major asset, borrow a small amount against it, and repay — lenders and borrowers both leave a footprint, and looping once shows real usage', cadence: 'keep the supply live for 8+ weeks and transact in at least four separate weeks', risk: 'liquidation if you borrow aggressively; keep health factor comfortably above 1.5', farmability: 82 },
  'Dexs': { act: 'provide liquidity in a core pair and route a handful of genuine swaps through the venue, including one limit or advanced order type if offered', cadence: 'keep LP live 6+ weeks, rebalance the range weekly, swap in separate weeks', risk: 'impermanent loss on volatile pairs; prefer stable or correlated pairs for the farming leg', farmability: 85 },
  'Derivatives': { act: 'open small, fully-collateralised positions in both directions over time and provide margin/liquidity to the vault if one exists; volume with real risk beats wash size', cadence: 'trade in at least six separate weeks, never one burst, and keep margin parked between sessions', risk: 'liquidation and funding-rate bleed; size positions so a total loss is tuition, not damage', farmability: 78 },
  'Basis Trading': { act: 'hold the delta-neutral product (long spot / short perp or the packaged vault share) rather than trading the legs yourself, so the balance is attributable', cadence: 'hold 8+ weeks through a funding-rate flip and add once after a drawdown', risk: 'funding can turn negative and the hedge can depeg from spot in stress', farmability: 66 },
  'Yield': { act: 'deposit into the flagship yield vault and hold the receipt; add a second, smaller position in a newer vault where early balances are scarcer', cadence: 'compound or top up every two weeks for a full quarter', risk: 'yield is often incentive-subsidised and can vanish; principal risk sits in the underlying strategy', farmability: 76 },
  'Yield Aggregator': { act: 'use the auto-compounding vaults across two underlying strategies and keep receipts un-staked unless staking is the documented points path', cadence: 'monthly top-ups for a quarter, plus one withdrawal-and-redeposit to show activity', risk: 'aggregator adds a contract layer over the base protocol; check what the vault actually holds', farmability: 74 },
  'RWA': { act: 'complete any KYC the issuer requires early, then hold the tokenised asset in your own wallet (not on an exchange) so the balance is visible on-chain', cadence: 'hold through at least two yield distributions and reinvest one distribution', risk: 'issuer, custody and redemption risk; exits can be gated or slow, and eligibility may exclude some regions', farmability: 48 },
  'CDP': { act: 'open a vault, mint a modest amount of the stablecoin against quality collateral, and use the minted coin in one partner protocol before repaying part of it', cadence: 'keep the vault open 8+ weeks with at least three interactions in separate weeks', risk: 'collateral liquidation and stablecoin depeg; over-collateralise well beyond the minimum', farmability: 72 },
  'Restaking': { act: 'restake through the native flow, delegate to an operator/AVS where the design allows, and keep the position rather than a liquid wrapper bought second-hand', cadence: 'hold a full quarter; slashing windows and unbonding queues reward patience', risk: 'slashing and long unbonding periods; your capital is locked when you may want it out', farmability: 68 },
  'Chain': { act: 'bridge a working balance in, use two or three native apps, and keep a residual balance plus a name/identity record if the chain offers one', cadence: 'transact weekly for 8+ weeks across different apps, not one contract repeatedly', risk: 'bridge risk on entry and exit; young chains can halt or reorg incentives entirely', farmability: 80 },
  'Prediction Market': { act: 'trade several markets with genuine, varied position sizes and provide liquidity in one long-dated market; resolution-week activity is the scarcest signal', cadence: 'activity in at least six separate weeks across different market categories', risk: 'binary outcomes: budget the farming leg as spend, and watch resolution-source disputes', farmability: 84 },
  'Payments': { act: 'route real payments through the rail — top up, pay, and keep a working float — rather than parking a static balance', cadence: 'weekly payment activity for two months, varied counterparties where possible', risk: 'custodial float and off-ramp risk; keep only working capital on the rail', farmability: 58 },
  'Insurance': { act: 'buy a small cover policy and, if the design allows, stake in the underwriting pool so both sides of the market see your wallet', cadence: 'hold cover through one full policy term and renew once', risk: 'underwriting losses are real; cover terms may exclude the failure you care about', farmability: 52 },
  'CeDeFi': { act: 'use the on-chain product leg (vault or tokenised note) from your own wallet and complete issuer KYC early so eligibility is never the blocker', cadence: 'hold through two distribution cycles and reinvest once', risk: 'centralised issuer/custody risk dominates; redemption terms matter more than headline yield', farmability: 45 },
};
const FALLBACK_PLAY: Play = { act: 'use the flagship product from your own wallet — deposit, transact, and hold the receipt position rather than a second-hand wrapper', cadence: 'stay active in at least six separate weeks over a full quarter', risk: 'smart-contract risk in a young protocol; size the position as tuition', farmability: 60 };

const CHEAP_CHAINS = ['Base', 'Arbitrum', 'Solana', 'Polygon', 'Optimism', 'Binance', 'Avalanche', 'Mantle', 'Linea', 'Monad'];
function preferredChain(chains: string[]): string {
  for (const c of CHEAP_CHAINS) if (chains.includes(c)) return c;
  return chains[0] ?? 'its home chain';
}
const money = (v: number) =>
  v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)}M`
  : v >= 1e3 ? `$${(v / 1e3).toFixed(0)}k` : `$${Math.round(v)}`;

function farmSteps(p: Protocol, ctx: { tier: string; ageYears: number | null; ticket: number; chain: string }): string[] {
  const play = (p.category && PLAYS[p.category]) || FALLBACK_PLAY;
  const cat = p.category ?? 'DeFi';
  const ageNote = ctx.ageYears === null
    ? 'DefiLlama records no listing date, so treat the launch clock as unknown and start the activity history now'
    : ctx.ageYears < 0.5
      ? `it only entered DefiLlama's record ${Math.max(1, Math.round(ctx.ageYears * 12))} months ago, so early-wallet history is still cheap to establish`
      : ctx.ageYears > 2.5
        ? `it has operated ${ctx.ageYears.toFixed(1)} years with no token recorded — overdue launches usually snapshot long, genuine histories, so consistency beats size`
        : `at ${ctx.ageYears.toFixed(1)} years with no token recorded it sits in the classic pre-launch window, where a quarter of real usage is the scarce asset`;
  const steps = [
    `Start on ${ctx.chain}: ${play.act}. ${p.name} records no token in this snapshot, so every balance and transaction is pre-launch history.`,
    `Size it in tiers: a $${ctx.ticket.toLocaleString('en-US')} working position is the meaningful tier at ${money(p.tvl_usd)} TVL; $${Math.max(100, Math.round(ctx.ticket / 4)).toLocaleString('en-US')} tests the flow first, and only scale toward $${(ctx.ticket * 4).toLocaleString('en-US')} once the mechanics and exits are proven.`,
    `Cadence: ${play.cadence}. Snapshot rules in past launches rewarded distinct active weeks and holding duration far more than one large deposit.`,
    `Broaden the footprint: ${p.chains.length > 1 ? `repeat a smaller version on a second of its ${p.chains.length} chains (${p.chains.slice(0, 3).join(', ')}) and use one partner integration` : `use one partner integration so the wallet is not a single-contract island`}; ${ageNote}.`,
    `Keep it clean and claim-ready: one wallet, no Sybil clusters, no wash volume, keep gas topped up on ${ctx.chain}, and save deposit/withdrawal receipts so eligibility can be proven if a checker ever disputes it.`,
    `Mind the ${cat} risk before scaling: ${play.risk}. Re-check TVL weekly — a 7-day move like the current ${p.change_7d === null ? 'unreported' : `${p.change_7d > 0 ? '+' : ''}${p.change_7d.toFixed(1)}%`} print is your signal to add, hold, or cut.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 597)}...` : s));
}

// ---- the radar --------------------------------------------------------------
export interface Row {
  slug: string; name: string; rank: number; implied_value_usd: number; farm_steps: string[];
  [k: string]: unknown;
}

export function buildRadar(snap: Snapshot) {
  const watch = new Set(snap.watchlist);
  const asOf = Date.parse(`${snap.as_of}T00:00:00Z`);

  // Live-token comps: winsorize mcap/TVL to [0.01, 3.0] so a token priced on
  // something other than TVL (a 400x outlier sits in this snapshot) cannot
  // drag a whole family. Medians, not means, for the same reason.
  const live = snap.protocols.filter((p) => p.symbol !== null && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const mult = (p: Protocol) => clamp(p.mcap_usd! / p.tvl_usd, 0.01, 3.0);
  const globalMedian = median(live.map(mult));
  const famPools = new Map<string, number[]>();
  const catPools = new Map<string, number[]>();
  for (const p of live) {
    const f = familyOf(p.category);
    famPools.set(f, [...(famPools.get(f) ?? []), mult(p)]);
    if (p.category) catPools.set(p.category, [...(catPools.get(p.category) ?? []), mult(p)]);
  }
  // Shrinkage in log space: a family with n comps keeps n/(n+8) of its own
  // median and borrows the rest from the global median.
  const shrunk = (pool: number[] | undefined, k: number) => {
    if (!pool || pool.length === 0) return { value: globalMedian, n: 0, raw: null as number | null };
    const raw = median(pool);
    const w = pool.length / (pool.length + k);
    return { value: Math.exp(w * Math.log(raw) + (1 - w) * Math.log(globalMedian)), n: pool.length, raw };
  };
  const comps = [...famPools.entries()]
    .map(([family, pool]) => ({
      family, n: pool.length, median: round(median(pool), 3),
      p25: round(quantile(pool, 0.25), 3), p75: round(quantile(pool, 0.75), 3),
      used: round(shrunk(pool, 8).value, 3),
    }))
    .sort((a, b) => b.n - a.n);

  const candidates = snap.protocols.filter((p) => watch.has(p.slug) || isCleanPreToken(p));

  const scored = candidates.map((p) => {
    const family = familyOf(p.category);
    const fam = shrunk(famPools.get(family), 8);
    const cat = shrunk(p.category ? catPools.get(p.category) : undefined, 6);
    // Blend the category read in only when it has at least 3 live comps.
    const multiple = cat.n >= 3
      ? Math.exp(0.5 * Math.log(fam.value) + 0.5 * Math.log(cat.value))
      : fam.value;

    const ageYears = p.listed_at ? (asOf - Date.parse(`${p.listed_at}T00:00:00Z`)) / (365.25 * 864e5) : null;
    const momentum = p.change_7d === null ? 0.98 : 1 + clamp(p.change_7d, -30, 30) / 100 * 0.35;
    const ageFactor = ageYears === null ? 0.94
      : clamp(0.86 + 0.26 * (1 - Math.exp(-Math.max(0, ageYears) / 1.2)) - Math.max(0, ageYears - 3) * 0.03, 0.8, 1.12);
    const breadth = clamp(0.94 + 0.06 * Math.log2(1 + p.chains.length), 0.94, 1.18);
    const sizeDecay = clamp((p.tvl_usd / 1e8) ** -0.08, 0.72, 1.18);
    const base = p.tvl_usd * multiple;
    const implied = Math.max(1, Math.round(base * momentum * ageFactor * breadth * sizeDecay));

    const play = (p.category && PLAYS[p.category]) || FALLBACK_PLAY;
    const chain = preferredChain(p.chains);
    const ticket = p.tvl_usd >= 5e8 ? 5000 : p.tvl_usd >= 1e8 ? 2500 : p.tvl_usd >= 3e7 ? 1000 : 500;
    const confidence = Math.round(clamp(
      34 + Math.min(26, fam.n * 2.2) + (cat.n >= 3 ? 10 : 0) + (ageYears !== null ? 10 : 0)
      + (p.change_7d !== null ? 8 : 0) + Math.min(8, p.chains.length) + (watch.has(p.slug) ? 4 : 0), 5, 97));
    const farmScore = Math.round(clamp(
      play.farmability * 0.42
      + clamp(Math.log10(Math.max(implied, 1e5)) - 5, 0, 3.4) * 9
      + (ageYears === null ? 4 : ageYears >= 0.4 && ageYears <= 3 ? 12 : ageYears < 0.4 ? 8 : 3)
      + (CHEAP_CHAINS.includes(chain) ? 8 : 2)
      + clamp((p.change_7d ?? 0) / 2, -8, 8)
      - clamp(Math.log10(Math.max(p.tvl_usd, 1e6)) - 8, 0, 1.6) * 6, 3, 98));
    const readiness = Math.round(clamp(
      (ageYears === null ? 30 : clamp(ageYears / 2.2, 0, 1) * 42)
      + clamp(Math.log10(Math.max(p.tvl_usd, 1e6)) - 6.5, 0, 3) * 11
      + Math.min(14, p.chains.length * 1.6)
      + clamp((p.change_7d ?? 0) / 1.5, -10, 11), 3, 97));

    return {
      slug: p.slug, name: p.name, category: p.category ?? 'Uncategorised', family,
      chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d,
      listed_at: p.listed_at, age_years: ageYears === null ? null : round(ageYears, 2),
      tier: watch.has(p.slug) ? 'watchlist' : 'early',
      implied_value_usd: implied,
      bridge: {
        multiple: round(multiple, 4), family_median: fam.raw === null ? null : round(fam.raw, 3),
        family_n: fam.n, category_n: cat.n, base_usd: Math.round(base),
        momentum: round(momentum), age: round(ageFactor), breadth: round(breadth), size_decay: round(sizeDecay),
      },
      scores: { confidence, farm: farmScore, readiness },
      ticket_usd: ticket, chain,
      farm_steps: farmSteps(p, { tier: watch.has(p.slug) ? 'watchlist' : 'early', ageYears, ticket, chain }),
      risk: play.risk,
    };
  });

  scored.sort((a, b) => b.implied_value_usd - a.implied_value_usd || b.tvl_usd - a.tvl_usd || a.slug.localeCompare(b.slug));
  const rows: Row[] = scored.map((r, i) => ({ ...r, rank: i + 1 }));

  const radar = {
    as_of: snap.as_of, floor_usd: snap.floor_usd,
    scanned: snap.protocols.length, watchlist_size: snap.watchlist.length,
    live_size: live.length, early_size: rows.filter((r) => r.tier === 'early').length,
    global_median: round(globalMedian, 3),
    total_implied_usd: rows.reduce((a, r) => a + r.implied_value_usd, 0),
    comps, rows,
  };
  return { board: rows, radar };
}

export function boardIssue(board: Row[], snap: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `${board.length} rows, gate wants 100-4000`;
  const slugs = new Set(snap.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let prev = Infinity;
  for (const [i, r] of board.entries()) {
    if (!slugs.has(r.slug) || seen.has(r.slug)) return `row ${i + 1}: slug ${r.slug} unknown or repeated`;
    seen.add(r.slug);
    if (r.rank !== i + 1) return `row ${i + 1}: rank ${r.rank}`;
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) return `${r.slug}: implied value`;
    if (r.implied_value_usd > prev) return `${r.slug}: implied value rises with rank`;
    prev = r.implied_value_usd;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug}: farm_steps count`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug}: farm step length ${s.trim().length}`;
  }
  for (const w of snap.watchlist) if (!seen.has(w)) return `watchlist slug ${w} missing`;
  return null;
}

export function dataScript(radar: unknown): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}
