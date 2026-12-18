// Only used by the bundled Kapil Trust example. Every date, cash flow and mark
// here is reproducible from a folio key. No customer inputs or network writes.
import type { Account, Commitment, Position } from "../lib/types";
import { brandNameOf } from "../lib/brandNames";
import { xirr } from "../lib/xirr";

export function seed(key: string) {
  let h = 2166136261;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
export const moneyRound = (n: number) => Math.round(n * 100) / 100;
export const dateOffset = (iso: string, days: number) =>
  new Date(Date.parse(iso) + days * 86400000).toISOString().slice(0, 10);
export const folioId = (p: Position) => p.accountId + "|" + p.securityKey;

const marks: Record<string, number> = {
  "integris-medtech": 0.87, "electromech-infraprojects": 1.69,
  "everest-fleet": 1.52, "innoviti-payment-solutions-private-ltd-pranav-koranne": 0.91,
  "onix-renewable": 1.35, "matrix-gas-and-renewables": 1.22, "incred-holdings": 1.44,
  "perplexity-investment": 1.94, "transigo-fleet": 1.18, "telawne-power": 1.28,
  "edugorilla-community": 0.79, "landcraft-retail-pvt-ltd-food-square": 1.36,
  "sky-capital-rising-titans-fund-i": 1.23, "blue-ashva-india-pool-account": 1.17,
};
const themes: [RegExp, string, string][] = [
  [/zepto|landcraft|pecked|retail|food|apparel|distillery/, "Consumer", "Track repeat orders and contribution margin"],
  [/integris|medtech|cure/, "Healthcare", "Review approvals and hospital adoption"],
  [/fleet|zippmat|aksum/, "Logistics", "Track fleet utilisation and route margins"],
  [/power|energy|renewable|gas|swapeco|karban|waterwala|drink-prime/, "Clean technology", "Review capacity additions and cash conversion"],
  [/incred|fintech|innoviti|credit/, "Financials", "Monitor collections and funding costs"],
  [/perplexity|runable|tech|hoopr|edugorilla|collabmates|we-voise/, "Technology", "Track paid adoption and customer retention"],
  [/holiday|stay-vista|infotech/, "Consumer services", "Review occupancy and customer acquisition costs"],
];
const directVehicles = /collabmates|karban|hoopr/;
function thesis(p: Position) {
  if (p.assetClass === "AIF" && !directVehicles.test(p.securityKey)) {
    return ["Private funds", /infra/.test(p.securityKey) ? "Income · monitor distributions and coverage"
      : /venture|ashva|inflexor/.test(p.securityKey) ? "Venture · reserve capital for follow-ons"
      : "Growth equity · review deployment and exits"];
  }
  const theme = themes.find(([pattern]) => pattern.test(p.securityKey));
  return theme ? [theme[1], theme[2]] : ["Industrials", "Track order conversion and operating margins"];
}

export type Trade = { date: string; type: string; cash: number; units: number };
export type Mark = { date: string; value: number; cost: number; units: number };
export type Investment = {
  id: string; account: Account; position: Position; legal: string; brand: string;
  fund: boolean; strategy: string; flows: Trade[]; history: Mark[]; commitment?: Commitment;
};
type PositionWithMark = Position & { quantity: number; costBasis: number; heldSince: string; priceAsOf: string };

function trades(p: PositionWithMark, commitment?: Commitment): Trade[] {
  const count = p.assetClass === "Unlisted" ? 2 + seed(folioId(p)) % 3 : 3;
  const days = (Date.parse(p.priceAsOf) - Date.parse(p.heldSince)) / 86400000;
  const calls = commitment?.calls.filter(c => c.date <= p.priceAsOf) ?? [];
  const paid = calls.length ? calls.reduce((s, c) => s + c.amount, 0) : p.costBasis;
  const weights = [0, 0, 0.62, 0.46, 0.38];
  const buys = calls.length ? calls : Array.from({ length: count }, (_, i) => ({
    date: dateOffset(p.heldSince, Math.round(days * 0.68 * i / (count - 1))),
    amount: moneyRound(paid * (i === 0 ? weights[count] : (1 - weights[count]) / (count - 1))),
  }));
  let cashLeft = paid, unitsLeft = p.quantity;
  const rows: Trade[] = buys.map((buy, i) => {
    const last = i === buys.length - 1;
    const cash = last ? moneyRound(cashLeft) : buy.amount;
    const precision = p.assetClass === "Unlisted" ? 1 : 1000;
    const units = last ? Math.round(unitsLeft * 1e6) / 1e6 : Math.round(p.quantity * cash / paid * precision) / precision;
    cashLeft -= cash;
    unitsLeft -= units;
    return { date: buy.date, type: calls.length ? "Capital call" : i ? "Follow-on" : "Initial investment", cash: -cash, units };
  });
  for (const d of commitment?.payouts ?? []) {
    if (d.date <= p.priceAsOf && d.gross > 0) rows.push({ date: d.date,
      type: d.kind === "capital" ? "Capital returned" : d.kind === "income" ? "Distribution" : "Equalisation",
      cash: d.gross, units: 0 });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

function marksFor(p: PositionWithMark, flows: Trade[]): Mark[] {
  const history: Mark[] = [];
  const first = Date.parse(p.heldSince), last = Date.parse(p.priceAsOf);
  if (!Number.isFinite(first) || !Number.isFinite(last) || first > last) throw new Error("Invalid demo dates for " + folioId(p));
  const start = new Date(first);
  // Quarterly snapshots cover only units acquired by that date.
  for (let q = Math.floor(start.getUTCMonth() / 3) + 1; ; q++) {
    const time = Date.UTC(start.getUTCFullYear(), q * 3, 0);
    if (time >= last) break;
    const date = new Date(time).toISOString().slice(0, 10);
    const through = flows.filter(f => f.date <= date);
    const units = through.reduce((s, f) => s + f.units, 0);
    const cost = moneyRound(through.reduce((s, f) => s + (f.cash < 0 ? -f.cash : 0), 0));
    const ratio = (time - first) / (last - first);
    const drift = Math.sin(q + seed(p.securityKey) % 10) * 0.035 * Math.sin(Math.PI * ratio);
    const value = p.valuedAtCost ? cost : moneyRound(cost * (1 + (p.marketValue / p.costBasis - 1) * ratio + drift));
    history.push({ date, value, cost, units });
  }
  history.push({ date: p.priceAsOf, value: p.marketValue, cost: p.costBasis, units: p.quantity });
  return history;
}

export function pooledIrr(rows: Investment[]) {
  const rate = xirr(rows.filter(r => !r.position.valuedAtCost).flatMap(({ flows, position: p }) => [
    ...flows.map(f => ({ date: new Date(f.date), amount: f.cash })),
    { date: new Date(p.priceAsOf!), amount: p.marketValue },
  ]));
  return rate == null ? null : rate * 100;
}

export function demoPortfolio(positions: Position[], accounts: Account[], commitments: Commitment[]) {
  const investments: Investment[] = [];
  const byAccount = new Map(accounts.map(a => [a.accountId, a]));
  const book = positions.map((p): Position => {
    if (p.marketValue <= 0 || p.assetClass === "Cash") return p;
    const account = byAccount.get(p.accountId)!;
    const id = folioId(p);
    const n = seed(id);
    const priceAsOf = p.priceAsOf ?? account.asOf;
    const costBasis = p.costBasis && !p.costUnavailable ? p.costBasis : moneyRound(p.marketValue / (0.8 + n % 82 / 100));
    const quantity = p.quantity || Math.max(100, Math.round(costBasis / (50 + seed(p.securityKey) % 1450)));
    const age = p.assetClass === "Equity" && n % 4 === 0 ? 80 + n % 235 : 490 + n % 1580;
    const heldSince = p.heldSince ?? dateOffset(priceAsOf, -age);
    const days = (Date.parse(account.asOf) - Date.parse(heldSince)) / 86400000;
    const common = { ...p, priceAsOf, heldSince, quantity, costBasis, costUnavailable: false,
      avgCost: p.avgCost ?? costBasis / quantity, currentPrice: p.currentPrice ?? p.marketValue / quantity };
    if (p.marketSide !== "private") return {
      ...common, ...(p.assetClass === "Equity" ? {
        daysToLT: days < 365 ? 365 - days : null, stCostBasis: days < 365 ? costBasis : 0,
        ltCostBasis: days >= 365 ? costBasis : 0,
      } : {}), unrealizedPnL: p.unrealizedPnL ?? moneyRound(p.marketValue - costBasis),
      returnPct: p.returnPct ?? (p.marketValue / costBasis - 1) * 100,
    };
    const commitment = commitments.find(c => c.accountId === p.accountId);
    const multiple = marks[p.securityKey];
    const marketValue = multiple ? moneyRound(costBasis * multiple) : p.marketValue;
    const valuedAtCost = !!p.valuedAtCost && !multiple;
    const [sector, strategy] = thesis(p);
    const position: PositionWithMark = { ...common, sector, marketValue, valuedAtCost,
      currentPrice: marketValue / quantity,
      heldSince: commitment?.calls[0]?.date ?? heldSince,
      unrealizedPnL: valuedAtCost ? null : moneyRound(marketValue - costBasis),
      returnPct: valuedAtCost ? null : (marketValue / costBasis - 1) * 100,
      reviewNote: valuedAtCost ? "Demo holding carried at cost" : "Illustrative demo valuation" };
    const names = brandNameOf(p.securityKey);
    const flows = trades(position, commitment);
    const row: Investment = { id, account, position, commitment, flows, history: marksFor(position, flows),
      legal: names?.legal ?? p.security, brand: names?.brand ?? p.security,
      fund: sector === "Private funds", strategy };
    position.positionIrrPct = pooledIrr([row]);
    investments.push(row);
    return position;
  });
  return { book, investments };
}
