import type { Account, AccountReturnCoverage, CashFlow, NavCoverage, NavPoint, Position } from "../lib/types";
import { moneyRound, seed, type Investment } from "./demoBook";

// Year-end and quarter-end values use the same marks as the private
// register. Between two marks carry the last one plus intervening purchases.
function privateBalance(r: Investment, date: string) {
  const h = r.history.filter(m => m.date <= date).pop();
  return (h?.value ?? 0) + r.flows.reduce((s, f) =>
    f.cash < 0 && f.date > (h?.date ?? "") && f.date <= date ? s - f.cash : s, 0);
}

export function demoHistory(asOf: string, accounts: Account[], positions: Position[], investments: Investment[]) {
  const end = new Date(asOf);
  const dates = Array.from({ length: 37 }, (_, i) =>
    new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 36 + i, 0)).toISOString().slice(0, 10));
  if (dates[dates.length - 1] !== asOf) dates.push(asOf);
  const byAccount: Record<string, NavPoint[]> = {};
  const records: Record<string, AccountReturnCoverage> = {};
  const cash: Record<string, CashFlow[]> = {};
  const byOwner: Record<string, NavPoint[]> = {};
  const entityFlows: Record<string, CashFlow[]> = {};
  const coverage: NavCoverage = { covered: [], single: [], unvalued: [], from: dates[0], to: asOf, panelCompleteFrom: dates[0] };
  const aggregate = (ids: string[]) => dates.map((date, i): NavPoint => ({
    period: date, date, nav: moneyRound(ids.reduce((s, id) => s + byAccount[id][i].nav, 0)),
    flowIn: moneyRound(ids.reduce((s, id) => s + (byAccount[id][i].flowIn ?? 0), 0)),
    accountsOnDate: ids.length, accountsCarried: 0, linkAccounts: ids.length, panelComplete: true, unreportedFlowValue: 0,
  }));
  for (const a of accounts) {
    const id = a.accountId;
    const held = positions.filter(p => p.accountId === id);
    const listed = held.reduce((s, p) => p.marketSide === "private" ? s : s + p.marketValue, 0);
    const rows = investments.filter(r => r.account.accountId === id);
    if (!rows.length && listed <= 0) {
      coverage.unvalued.push({ accountId: id, provider: a.provider, accountNo: a.accountNo, bookValue: 0 });
      records[id] = { record: null, gap: null, notApplicable: "No current demo holdings", latestValuationDate: a.asOf };
      continue;
    }
    const movements = rows.flatMap(r => r.flows.filter(f => f.date > dates[0]).map(f =>
      ({ amount: f.cash, date: f.date, description: f.type }))).sort((x, y) => x.date.localeCompare(y.date));
    const n = seed(id);
    const history = byAccount[id] = dates.map((date, i) => {
      const months = (Date.parse(asOf) - Date.parse(date)) / 2629800000;
      const cycle = 1 + 0.04 * Math.sin(months * 0.64) + 0.018 * Math.sin(months * (n % 6 + 1));
      const nav = listed * cycle / (1.08 + n % 12 / 100) ** (months / 12) + rows.reduce((s, r) => s + privateBalance(r, date), 0);
      const net = movements.filter(f => f.date > dates[i - 1] && f.date <= date).reduce((s, f) => s - f.amount, 0);
      return { date, period: date, nav: moneyRound(nav), flowIn: moneyRound(net) };
    });
    const value = history[history.length - 1].nav;
    const flows = cash[id] = [{ date: dates[0], amount: -history[0].nav, description: "Opening portfolio value · demo" }, ...movements];
    const source = "demo-" + id + "-investor-report";
    records[id] = { latestValuationDate: asOf, gap: null, record: { asOf, value, flows, source, flowSources: [source], capitalRecordTo: asOf } };
    coverage.covered.push({ accountId: id, points: dates.length, first: dates[0], last: asOf, latestValue: value, bookValue: value, flowBasis: "demo" });
    (entityFlows[a.owner] ??= []).push(...flows);
  }
  for (const owner of Object.keys(entityFlows)) {
    byOwner[owner] = aggregate(accounts.filter(a => a.owner === owner && byAccount[a.accountId]).map(a => a.accountId));
  }
  return { nav: aggregate(Object.keys(byAccount)), byAccount, records, cash, byOwner, entityFlows, coverage };
}
