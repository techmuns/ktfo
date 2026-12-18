// The prebuild selects the demo only for the explicitly marked sample snapshot
// with an empty archive. An ingested book always passes through unchanged.
import * as base from "./glowData";
import { demoHistory } from "./demoHistory";
import { demoPortfolio, moneyRound } from "./demoBook";
import { demo } from "./demoMode.json";

export * from "./glowData";
export const DEMO = demo;
// The placeholder review accounts all say "MOPWM". Distinct folio numbers
// keep the statement and income joins from grouping different owners together.
export const BOOK_ACCOUNTS = demo ? base.BOOK_ACCOUNTS.map((a, i) =>
  a.accountNo === "MOPWM" ? { ...a, accountNo: "MOPWM-" + (i + 1) } : a) : base.BOOK_ACCOUNTS;
const example = demo ? demoPortfolio(base.BOOK_POSITIONS, BOOK_ACCOUNTS, base.BOOK_COMMITMENTS) : null;
export const INVESTMENTS = example?.investments ?? [];
export const BOOK_POSITIONS = example?.book ?? base.BOOK_POSITIONS;
const privateValue = moneyRound(INVESTMENTS.reduce((s, r) => s + r.position.marketValue, 0));
export const BOOK_SUMMARY = example ? {
  ...base.BOOK_SUMMARY, privateValue, totalValue: moneyRound(base.BOOK_SUMMARY.totalValue - base.BOOK_SUMMARY.privateValue + privateValue),
} : base.BOOK_SUMMARY;

const history = demo ? demoHistory(base.BOOK_AS_OF, BOOK_ACCOUNTS, BOOK_POSITIONS, INVESTMENTS) : null;
export const BOOK_NAV_HISTORY = history?.nav ?? base.BOOK_NAV_HISTORY;
export const BOOK_ACCOUNT_NAV_HISTORY = history?.byAccount ?? base.BOOK_ACCOUNT_NAV_HISTORY;
export const BOOK_NAV_COVERAGE = history?.coverage ?? base.BOOK_NAV_COVERAGE;
export const BOOK_ACCOUNT_CASH_FLOWS = history?.cash ?? base.BOOK_ACCOUNT_CASH_FLOWS;
export const BOOK_ACCOUNT_RETURN_RECORDS = history?.records ?? base.BOOK_ACCOUNT_RETURN_RECORDS;
export const BOOK_ENTITY_CASH_FLOWS = history?.entityFlows ?? base.BOOK_ENTITY_CASH_FLOWS;
export const DEMO_ENTITY_HISTORY = history?.byOwner;
export const BOOK_CAPITAL_GAINS = demo ? base.BOOK_CAPITAL_GAINS.map(g => {
  const held = BOOK_POSITIONS.filter(p => p.accountId === g.accountId && p.assetClass === "Equity");
  if (!held.length) return g;
  const pnl = (short: boolean) => moneyRound(held.filter(p => (p.daysToLT != null) === short)
    .reduce((s, p) => s + (p.unrealizedPnL ?? 0), 0));
  return { ...g, unrealisedST: pnl(true), unrealisedLT: pnl(false) };
}) : base.BOOK_CAPITAL_GAINS;
