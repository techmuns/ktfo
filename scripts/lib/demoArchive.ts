// Build-only synthetic documents. They live under the revisioned views, never
// in public/audit (which is input to ingest and must remain untouched).
import { BOOK_ACCOUNTS, BOOK_CAPITAL_GAINS, BOOK_POSITIONS, INVESTMENTS } from "../../src/data/book";
import { BOOK_FUND_NAVS } from "../../src/data/fundNavs";
import { dateOffset, folioId, moneyRound, seed } from "../../src/data/demoBook";
import type { ArchiveDoc } from "../../src/lib/ledgerModel";
import type { FundPortfolio, Index, LookthroughHolding } from "../../src/lib/lookthrough";
import type { Position } from "../../src/lib/types";

type Grid = (string | number | null)[][];
type Write = (name: string, value: unknown) => void;
const equities = [...new Map(BOOK_POSITIONS.filter(p => p.assetClass === "Equity" && p.isin && p.marketValue > 0)
  .map(p => [p.securityKey, p])).values()];

export function demoArchive(put: Write) {
  const docs: ArchiveDoc[] = [];
  const manifest: object[] = [];
  const privateById = new Map(INVESTMENTS.map(row => [row.id, row]));
  for (const a of BOOK_ACCOUNTS) {
    const positions = BOOK_POSITIONS.filter(p => p.accountId === a.accountId);
    const trades: NonNullable<ArchiveDoc["transactions"]> = [];
    const income: NonNullable<ArchiveDoc["income"]> = [];
    const lots: NonNullable<ArchiveDoc["capitalGains"]> = [];
    const history: Grid = [["Investment", "Date", "Units", "Cost (INR)", "Value (INR)", "Basis"]];
    const activity: Grid = [["Investment", "Date", "Type", "Units", "Cash flow (INR)"]];
    const holdings: Grid = [["Holding", "Class", "Units", "Cost (INR)", "Value (INR)", "As of"]];
    const record = (p: Position, side: "buy" | "sell", date: string, quantity: number, gross: number) => {
      trades.push({ security: p.security, securityKey: p.securityKey, isin: p.isin, assetClass: p.assetClass,
        side, date, settlementDate: date, quantity, unitPrice: gross / quantity, gross, net: gross, charges: 0, exchange: p.marketSide === "private" ? null : "NSE" });
    };
    for (const p of positions) {
      holdings.push([p.security, p.assetClass, p.quantity, p.costBasis, p.marketValue, p.priceAsOf ?? a.asOf]);
      const row = privateById.get(folioId(p));
      if (row) {
        for (const f of row.flows) {
          activity.push([row.legal, f.date, f.type, f.units, f.cash]);
          if (f.units > 0) record(p, "buy", f.date, f.units, -f.cash);
        }
        for (const h of row.history) history.push([row.legal, h.date, h.units, h.cost, h.value, p.valuedAtCost ? "At cost" : "Demo valuation"]);
      } else if (p.assetClass !== "Cash" && p.heldSince && p.quantity && p.costBasis) {
        record(p, "buy", p.heldSince, p.quantity, p.costBasis);
        if (p.assetClass !== "Equity") continue;
        const rate = 1 + seed(p.securityKey) % 24;
        const amount = moneyRound(p.quantity * rate);
        income.push({ security: p.security, securityKey: p.securityKey, quantity: p.quantity, kind: "Dividend",
          exDate: dateOffset(a.asOf, -49), receivedDate: dateOffset(a.asOf, -40), ratePerUnit: rate,
          receivable: amount, received: amount, tds: 0, netAmount: amount, entitlement: null });
      }
    }
    // Matched round trips reproduce the existing family's yearly gain totals
    // without changing current quantities. Each is a summary lot for the year.
    const cg = BOOK_CAPITAL_GAINS.find(g => g.accountId === a.accountId);
    for (const year of cg?.realisedByYear ?? []) {
      if (!year.fy) continue;
      for (const term of ["st", "lt"] as const) {
        const gain = year[term];
        if (!gain) continue;
        const p = equities[seed(a.accountId + year.fy + term) % equities.length];
        const saleDate = [dateOffset(year.fy, term === "st" ? 100 : 235), cg?.periodTo ?? a.asOf].sort()[0];
        const grandfathered = term === "lt" && year.fy < "2021-04-01";
        const daysHeld = term === "st" ? 84 : grandfathered ? 1500 : 474;
        const purchaseDate = dateOffset(saleDate, -daysHeld);
        const purchaseAmount = moneyRound(Math.abs(gain) * 3 + 50000), saleAmount = moneyRound(purchaseAmount + gain);
        const quantity = Math.ceil(purchaseAmount / (p.currentPrice || 100));
        record(p, "buy", purchaseDate, quantity, purchaseAmount);
        record(p, "sell", saleDate, quantity, saleAmount);
        const tax = { effectiveCost: purchaseAmount, effectiveLongTerm: term === "lt" ? gain : 0,
          priceOn31Jan2018: grandfathered ? moneyRound(purchaseAmount / quantity * 0.92) : null };
        lots.push({ ...tax, security: p.security, securityKey: p.securityKey, isin: p.isin, saleDate, purchaseDate, quantity, daysHeld,
          saleRate: saleAmount / quantity, saleAmount, purchaseRate: purchaseAmount / quantity, purchaseAmount,
          shortTerm: term === "st" ? gain : 0, longTerm: term === "lt" ? gain : 0 });
      }
    }
    const save = (reportType: string, name: string, data: Partial<ArchiveDoc>, sheets: Record<string, Grid>) => {
      const fileKey = "demo-" + a.accountId + "-" + reportType;
      const meta = { docKey: fileKey, fileKey, provider: a.provider, owner: a.owner, ownerId: a.ownerId,
        strategy: a.strategy, familyGroup: a.familyGroup ?? null, accountNo: a.accountNo, asOf: a.asOf,
        reportType, label: [a.provider, a.accountNo, name].join(" · "), fy: a.asOf,
        sourcePath: "source/Demo/Demo " + name + " " + a.accountNo + ".xlsx",
        source: "Synthetic · Kapil Trust", pages: Object.keys(sheets).length,
        status: "ok", warnings: 0, sections: Object.keys(sheets),
        sheets: Object.entries(sheets).map(([key, rows]) => ({ key, name: key, rows: rows.length, cols: rows[0].length })) };
      const dates = [...trades.map(t => t.date!), ...income.map(i => i.exDate!)].sort();
      const doc = { ...meta, periodFrom: dates[0] ?? a.asOf, periodTo: a.asOf, ...data };
      manifest.push(meta);
      docs.push(doc);
      put("audit/" + fileKey + "/document.json", doc);
      for (const [key, rows] of Object.entries(sheets)) put("audit/" + fileKey + "/" + key + ".json", { name: key, rows });
    };
    if (positions.length || trades.length) {
      const sheets: Record<string, Grid> = { Holdings: holdings };
      if (activity.length > 1) Object.assign(sheets, { Activity: activity, Valuations: history });
      if (trades.length) sheets.Trades = [["Security", "Date", "Side", "Quantity", "Rate", "Amount (INR)"],
        ...trades.map(t => [t.security, t.date, t.side, t.quantity, t.unitPrice, t.net])];
      save("investor-report", "Portfolio", { holdings: positions, transactions: trades }, sheets);
    }
    if (lots.length) save("capital-gain", "Realised gains", { capitalGains: lots }, {
      Gains: [["Security", "Bought", "Sold", "Cost", "Proceeds", "Short term", "Long term"],
        ...lots.map(l => [l.security, l.purchaseDate, l.saleDate, l.purchaseAmount, l.saleAmount, l.shortTerm, l.longTerm])] });
    if (income.length) save("dividend-statement", "Dividends", { income }, {
      Dividends: [["Security", "Ex date", "Received", "Shares", "Rate", "Income (INR)"],
        ...income.map(i => [i.security, i.exDate, i.receivedDate, i.quantity, i.ratePerUnit, i.netAmount])] });
  }
  put("audit/manifest.json", manifest);
  return docs;
}

export function demoLookthrough(put: Write) {
  const index: Index = { schemes: {}, source: { name: "Synthetic fund portfolios" }, unresolved: [] };
  const portfolios: Record<string, FundPortfolio> = {};
  for (const p of BOOK_POSITIONS) {
    if (p.assetClass !== "Mutual Fund" || index.schemes[p.securityKey]) continue;
    const offset = seed(p.securityKey);
    const schemecode = String(800000 + Object.keys(portfolios).length);
    // Display the scheme NAV even for closed folios. The separate valuation
    // overlay still checks usableForValue before pricing any position.
    const published = BOOK_FUND_NAVS.find(n => n.securityKey === p.securityKey);
    const price = published?.nav ?? p.currentPrice;
    const date = published?.date ?? p.priceAsOf ?? BOOK_ACCOUNTS.find(a => a.accountId === p.accountId)!.asOf;
    const overnight = /overnight|liqbees/i.test(p.security);
    const liquid = /liquid/i.test(p.security);
    const hybrid = /balanced|arbitrage/i.test(p.security);
    const weights = overnight || liquid ? [] : hybrid ? [13, 12, 11, 10, 9, 8, 7] : [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 3];
    const holdings: LookthroughHolding[] = weights.map((pctAum, i) => {
      const eq = equities[(offset + i) % equities.length];
      return { name: eq.security, pctAum, isin: eq.isin ?? null, shares: null, assetClass: "Equity",
        sector: eq.sector, rating: null, marketValueCr: pctAum * 10 };
    });
    const instrument = (name: string, pctAum: number, assetClass: string, rating: string | null = null) =>
      holdings.push({ name, pctAum, isin: null, shares: null, assetClass, sector: null, rating, marketValueCr: pctAum * 10 });
    if (liquid || hybrid) instrument("Government of India Treasury Bills", liquid ? 48 : 25, "Debt", "SOV");
    if (liquid) instrument("Demo bank certificates of deposit", 40, "Debt", "A1+");
    if (overnight) instrument("Overnight triparty repo", 98, "Cash & equiv");
    instrument("Cash and net current assets", 100 - holdings.reduce((s, h) => s + h.pctAum, 0), "Cash & equiv");
    const byClass: Record<string, number> = {}, split: Record<string, number> = {};
    for (const h of holdings) {
      const key = h.assetClass!;
      byClass[key] = (byClass[key] ?? 0) + 1;
      split[key] = (split[key] ?? 0) + h.pctAum;
    }
    const allocation = Object.entries(split).map(([key, pct]) => ({ class: key, pct }));
    const nav: FundPortfolio["nav"] = { value: price, date, prev: null, prevDate: null, changePct: null };
    const returns: FundPortfolio["returns"] = {};
    if (price && price > 0) {
      const rate = liquid || overnight ? 0.06 : hybrid ? 0.084 : 0.105 + offset % 8 / 100;
      const startNav = (days: number) => price / (1 + rate) ** (days / 365);
      nav.prev = published?.prev ?? startNav(1);
      nav.prevDate = published?.prevDate ?? dateOffset(date, -1);
      nav.changePct = 100 * (price / nav.prev - 1);
      for (const [period, days] of Object.entries({ "1M": 30, "3M": 91, "6M": 182, "1Y": 365, "3Y": 1095, "5Y": 1825 })) {
        returns[period] = { value: 100 * (days > 365 ? rate : price / startNav(days) - 1),
          startNav: startNav(days), endNav: price, kind: days > 365 ? "CAGR" : "simple", startDate: dateOffset(date, -days), endDate: date };
      }
    }
    index.schemes[p.securityKey] = { schemecode, scheme: p.security, isin: p.isin ?? null, matchedVia: "Demo",
      plan: /regular/i.test(p.security) ? "Regular" : "Direct", nav, navDate: date, holdingsAsOf: date, holdingsSource: null };
    portfolios[schemecode] = { ...index.schemes[p.securityKey], amc: null, option: /IDCW/.test(p.security) ? "IDCW" : "Growth",
      classification: overnight ? "Overnight" : liquid ? "Liquid" : hybrid ? "Hybrid" : "Equity",
      amfiSchemeName: p.security, nav, returns, returnsAsOf: date, fundAumCr: 1000, holdingsSource: null,
      section: "Demo portfolio", coveragePct: 100, allocation, holdings, counts: { holdings: holdings.length, byClass } };
    put("lookthrough/" + schemecode + ".json", portfolios[schemecode]);
  }
  put("lookthrough/index.json", index);
  return { index, portfolios };
}
