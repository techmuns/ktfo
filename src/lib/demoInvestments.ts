import { pooledIrr, type Investment } from "../data/demoBook";
import type { ReturnMeasure } from "./analytics";

export type InvestmentGroup = ReturnType<typeof summarize>;
export const total = (rows: Investment[], read: (row: Investment) => number) =>
  rows.reduce((sum, row) => sum + read(row), 0);

export function summarize(name: string, rows: Investment[]) {
  const cost = total(rows, r => r.position.costBasis!);
  const value = total(rows, r => r.position.marketValue);
  const asOf = rows.map(r => r.position.priceAsOf!).sort();
  const dates = rows.map(r => r.position.heldSince!).sort();
  const marked = rows.filter(r => !r.position.valuedAtCost);
  const invested = total(marked, r => r.position.costBasis!);
  const flows = marked.flatMap(r => r.flows);
  const paid = -flows.filter(f => f.cash < 0).reduce((s, f) => s + f.cash, 0);
  const distributions = flows.filter(f => f.cash > 0).reduce((s, f) => s + f.cash, 0);
  const multiple = paid > 0 ? (total(marked, r => r.position.marketValue) + distributions) / paid : null;
  return {
    name, rows, cost, value, dates, asOf, multiple,
    pnl: invested ? value - cost : null, irr: pooledIrr(rows),
    units: total(rows, r => r.position.quantity!),
    committed: total(rows, r => r.commitment?.committed ?? 0),
    uncalled: total(rows, r => r.commitment?.undrawn ?? 0),
    distributions: total(rows, r => r.flows.reduce((s, f) => s + Math.max(0, f.cash), 0)),
  };
}

// Modified Dietz for the two calendar windows. Only marks and cash flows
// inside each holding's own dated period contribute to its result.
function periodReturn(rows: Investment[], previous: boolean) {
  let gain = 0, capital = 0;
  for (const row of rows) {
    if (row.position.valuedAtCost) continue;
    const year = Number(row.position.priceAsOf!.slice(0, 4)) - Number(previous);
    const from = (year - 1) + "-12-31";
    const to = previous ? year + "-12-31" : row.position.priceAsOf!;
    const start = row.history.find(h => h.date === from)?.value;
    const end = row.history.find(h => h.date === to)?.value;
    if (end == null || (start == null && row.position.heldSince! <= from)) return null;
    gain += end - (start ?? 0);
    capital += start ?? 0;
    for (const f of row.flows) {
      if (f.date <= from || f.date > to) continue;
      gain += f.cash;
      capital -= f.cash * (Date.parse(to) - Date.parse(f.date)) / (Date.parse(to) - Date.parse(from));
    }
  }
  return capital > 0 ? 100 * gain / capital : null;
}

export function investmentReturn(g: InvestmentGroup, measure: ReturnMeasure) {
  if (g.multiple == null) return null;
  switch (measure) {
    case "absolute": return (g.multiple - 1) * 100;
    case "calendar": return periodReturn(g.rows, true);
    case "ytd": return periodReturn(g.rows, false);
    case "cagr": {
      if (g.rows.some(r => r.flows.length !== 1) || g.dates[0] !== g.dates[g.dates.length - 1]) return null;
      const years = (Date.parse(g.asOf[0]) - Date.parse(g.dates[0])) / 31536000000;
      return years > 0 ? (g.multiple ** (1 / years) - 1) * 100 : null;
    }
    default: return g.irr;
  }
}

export function investmentSections(rows: Investment[], brand: boolean) {
  return [
    { id: "companies", title: "Private companies (valued)", fund: false, atCost: false },
    { id: "cost", title: "Private companies (held at cost)", fund: false, atCost: true },
    { id: "funds", title: "Private funds (valued)", fund: true, atCost: false },
    { id: "fundCost", title: "Private funds (held at cost)", fund: true, atCost: true },
  ].flatMap(section => {
    const members = rows.filter(r => r.fund === section.fund && !!r.position.valuedAtCost === section.atCost);
    if (!members.length) return [];
    const groups = new Map<string, Investment[]>();
    for (const r of members) {
      const key = brand ? r.brand : r.legal;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(r);
    }
    return [{ ...section, summary: summarize(section.title, members),
      groups: Array.from(groups, ([name, group]) => summarize(name, group)).sort((a, b) => b.value - a.value) }];
  });
}

export async function privateReport(rows: Investment[], strategy: (r: Investment) => string, watched: string[]) {
  const { utils, writeFile } = await import("xlsx");
  const workbook = utils.book_new();
  const sheet = (name: string, records: Record<string, string | number | boolean | null>[]) => {
    const ws = utils.json_to_sheet(records);
    ws["!cols"] = Object.keys(records[0]).map(key => ({ wch: Math.min(56, Math.max(15, key.length + 3, ...records.map(r => String(r[key]).length))) }));
    ws["!autofilter"] = { ref: ws["!ref"]! };
    utils.book_append_sheet(workbook, ws, name);
  };
  const title = (r: Investment) => ({ "Legal name": r.legal, Brand: r.brand, Owner: r.account.owner, Folio: r.account.accountNo });
  const totals = summarize("Portfolio", rows);
  sheet("Demo overview", [{ Portfolio: "Kapil Trust · synthetic data", Folios: rows.length,
    "Cost (INR)": totals.cost, "Value (INR)": totals.value, "XIRR on valued holdings (%)": totals.irr }]);
  sheet("Holdings", rows.map(r => ({
    ...title(r), Type: r.fund ? "Fund" : "Company", Sector: r.position.sector, Strategy: strategy(r),
    "First investment": r.position.heldSince!, "As of": r.position.priceAsOf!, Basis: r.position.valuedAtCost ? "At cost" : "Valued",
    Units: r.position.quantity, "Cost (INR)": r.position.costBasis, "Value (INR)": r.position.marketValue,
    "Unrealised P&L (INR)": r.position.unrealizedPnL, "XIRR (%)": r.position.positionIrrPct ?? null,
    "Weight at cost (%)": 100 * r.position.costBasis! / totals.cost, "Weight at value (%)": 100 * r.position.marketValue / totals.value,
    "Committed (INR)": r.commitment?.committed ?? null, "Uncalled (INR)": r.commitment?.undrawn ?? null,
    Watchlist: watched.includes(r.brand),
  })));
  sheet("Transactions", rows.flatMap(r => r.flows.map(f => ({ ...title(r), Date: f.date, Type: f.type, Units: f.units, "Cash flow (INR)": f.cash }))));
  sheet("Valuations", rows.flatMap(r => r.history.map(h => ({ ...title(r), Date: h.date, Units: h.units, "Cost (INR)": h.cost, "Value (INR)": h.value }))));
  writeFile(workbook, "Kapil-Trust-Private-Market-Demo.xlsx", { compression: true });
}
