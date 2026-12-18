import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOOK_ACCOUNTS, BOOK_AS_OF, BOOK_POSITIONS, BOOK_SUMMARY, BOOK_NAV_HISTORY, BOOK_ACCOUNT_RETURN_RECORDS, BOOK_ACCOUNT_NAV_HISTORY, DEMO, INVESTMENTS } from "../../data/book";
import manifest from "../../data/readModels.json";
import { investmentSections, summarize } from "../demoInvestments";
import { investorAnnualReturn, investorPeriodReturn } from "../investorSummary";
import type { Portfolio } from "../types";
import { scopePortfolio } from "../memberScope";
import { demoIndices, demoPrices } from "../../data/demoMarkets";
import type { FundPortfolio } from "../lookthrough";
import { publicPrivateSplit } from "../analytics";

if (DEMO) {
  const near = (x: number, y: number) => assert.ok(Math.abs(x - y) < 0.02, x + " != " + y);
  const read = (path: string) => JSON.parse(readFileSync("public/views/" + manifest.revision + "/" + path + ".json", "utf8"));
  const count = INVESTMENTS.reduce((s, r) => s + r.flows.length, 0);
  const history = INVESTMENTS.reduce((s, r) => s + r.history.length, 0);
  const ids = new Set(INVESTMENTS.map(r => r.id));
  assert.equal(ids.size, INVESTMENTS.length);
  assert.ok(INVESTMENTS.length >= 80 && count >= 200 && history > 500);
  const docs = read("audit/manifest");
  assert.ok(docs.length > 75);
  for (const r of INVESTMENTS) {
    const p = r.position;
    const last = r.history[r.history.length - 1];
    assert.equal(last.date, p.priceAsOf);
    assert.equal(last.value, p.marketValue);
    assert.ok(r.flows.every(f => f.date >= p.heldSince! && f.date <= last.date));
    assert.ok(r.history.every(h => h.units > 0 && h.cost > 0 && h.value > 0));
    near(r.flows.reduce((s, f) => s + f.units, 0), p.quantity!);
    near(r.flows.reduce((s, f) => s - Math.min(0, f.cash), 0), r.commitment?.paid ?? p.costBasis!);
    if (p.valuedAtCost) {
      assert.equal(p.positionIrrPct, null);
      assert.ok(r.history.every(m => m.cost === m.value));
    } else {
      assert.ok(Number.isFinite(p.positionIrrPct));
      const npv = r.flows.reduce((s, f) => s + f.cash * (1 + p.positionIrrPct! / 100) **
        ((Date.parse(last.date) - Date.parse(f.date)) / 31536000000), last.value);
      assert.ok(Math.abs(npv) < 1, r.id + " residual " + npv);
    }
    const doc = docs.find((d: { fileKey: string }) => d.fileKey === "demo-" + r.account.accountId + "-investor-report");
    for (const key of ["Activity", "Valuations", "Holdings"]) {
      const sheet = read("audit/" + doc.fileKey + "/" + key);
      assert.ok(sheet.rows.some((row: string[]) => row[0] === (key === "Holdings" ? p.security : r.legal)));
    }
  }
  for (const idx of demoIndices().indices) {
    const prices = demoPrices(idx.symbol, idx.label);
    near(prices.last_value, idx.level!);
    near(prices.returns.d1!, idx.changePct!);
    assert.ok(Number.isFinite(prices.returns.ytd) && Number.isFinite(prices.returns.qtd));
  }
  if (manifest.demoFunds) {
    const funds = Object.values(read("lookthrough").portfolios) as FundPortfolio[];
    assert.ok(funds.length > 10);
    for (const f of funds) {
      near(f.holdings.reduce((s, h) => s + h.pctAum, 0), 100);
      if (/liquid|overnight|liqbees/i.test(f.scheme!)) assert.ok(!f.holdings.some(h => h.assetClass === "Equity"));
      assert.ok(f.nav.value && f.nav.prev && f.returns["1Y"].value > 0);
    }
  }
  const all = summarize("All", INVESTMENTS);
  near(all.value, BOOK_SUMMARY.privateValue);
  near(all.value, publicPrivateSplit(BOOK_POSITIONS).private);
  near(BOOK_NAV_HISTORY[BOOK_NAV_HISTORY.length - 1].nav, BOOK_SUMMARY.totalValue);
  near(read("consolidated/book").totalValue, BOOK_SUMMARY.totalValue);
  for (const brand of [true, false]) {
    const sections = investmentSections(INVESTMENTS, brand);
    assert.equal(sections.length, 4);
    const groups = sections.flatMap(section => section.groups);
    near(groups.reduce((s, g) => s + g.value, 0), all.value);
    near(groups.reduce((s, g) => s + g.cost, 0), all.cost);
    assert.equal(groups.reduce((s, g) => s + g.rows.length, 0), INVESTMENTS.length);
  }
  const portfolio: Portfolio = { accounts: BOOK_ACCOUNTS, positions: BOOK_POSITIONS, accountReturnRecords: BOOK_ACCOUNT_RETURN_RECORDS,
    demoNavByAccount: BOOK_ACCOUNT_NAV_HISTORY, navHistory: BOOK_NAV_HISTORY, capitalGains: [], commitments: [],
    privateMarkets: { peFunds: [], preIpoFunds: [], unlistedCompanies: [], debtFunds: [], closedFunds: [], startups: [] },
    ...BOOK_SUMMARY, baseCurrency: "INR", uploadedAt: "", fileName: "Demo" };
  assert.ok(Number.isFinite(investorAnnualReturn(portfolio).pct));
  for (const period of ["fytd", "ytd"] as const) {
    const result = investorPeriodReturn(portfolio, new Date(), period);
    assert.ok(Number.isFinite(result.pct), result.reason ?? "");
    const closes = result.flows.filter(f => f.date.toISOString().slice(0, 10) === result.end);
    near(closes.reduce((s, f) => s + f.amount, 0), BOOK_SUMMARY.totalValue);
  }
  for (const owner of new Set(BOOK_ACCOUNTS.map(a => a.ownerId!))) {
    const scoped = scopePortfolio(portfolio, new Set([owner]));
    near(scoped.privateValue, summarize(owner, INVESTMENTS.filter(r => r.account.ownerId === owner)).value);
  }
  console.log("PASS demo", { folios: INVESTMENTS.length, transactions: count, history, value: all.value, cost: all.cost, irr: all.irr, documents: docs.length });
}
