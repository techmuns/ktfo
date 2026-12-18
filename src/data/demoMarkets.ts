import { computeReturns } from "../../shared/seriesReturns.mjs";
import type { ActionFeed } from "../lib/corporateActions";
import type { IndexFeed } from "../lib/indices";
import type { PriceHistory } from "../lib/prices";
import type { Position } from "../lib/types";
import { dateOffset, moneyRound, seed } from "./demoBook";

const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const indices: [string, string, string, number, number][] = [
  ["nifty-50", "Nifty 50", "^NSEI", 25728.55, 68.3],
  ["nifty-500", "Nifty 500", "^CRSLDX", 24122.05, 92.45],
  ["nifty-midcap-150", "Nifty Midcap 150", "NIFTYMIDCAP150.NS", 22859.25, 135.25],
  ["nifty-smallcap-250", "Nifty Smallcap 250", "NIFTYSMLCAP250.NS", 18164.15, 118.4],
];
export function demoIndices(): IndexFeed {
  const fetchedAt = new Date().toISOString();
  return { ok: true, source: "Demo", fetchedAt, resolved: 4, requested: 4,
    indices: indices.map(([id, label, symbol, level, change]) => ({
      id, label, symbol, level, change, ok: true, reason: null, sessionDate: today(),
      prevClose: level - change, prevCloseDate: dateOffset(today(), -1), changePct: change / (level - change) * 100,
      dayHigh: level * 1.003, dayLow: level * 0.992, high52: level * 1.07, low52: level * 0.81, asOf: fetchedAt,
    })) };
}

export function demoActions(positions: Position[], ticker: (p: Position) => string | null): ActionFeed {
  const unique = new Map(positions.filter(p => p.assetClass === "Equity" && ticker(p)).map(p => [p.securityKey, p]));
  const rows = Array.from(unique.values(), p => {
    const n = seed(p.securityKey);
    const exDate = dateOffset(today(), -(1 + n % 52));
    return { id: "demo-" + p.securityKey, company: p.security, ticker: ticker(p)!, isin: p.isin ?? null,
      type: "dividend", purpose: "Demo interim dividend", exDate, recordDate: exDate, source: "Demo", sourceUrl: null,
      cashPerShare: moneyRound((p.currentPrice ?? 100) * (0.002 + n % 90 / 10000)), issue: null, factor: null };
  });
  return { version: 1, capturedAt: new Date().toISOString(), requestedFrom: "2019-01-01",
    requestedTo: today(), verifiedThrough: today(), symbols: null, isins: [], sourceUrl: "", rows };
}

export function demoPrices(symbol: string, name: string, mark?: number | null, previous?: number | null): PriceHistory {
  const n = seed(symbol);
  const last = today();
  const count = 3654;
  const index = indices.find(i => i[2] === symbol);
  const level = mark ?? index?.[3] ?? 18000 + n % 50000;
  const t = Array.from({ length: count }, (_, i) => dateOffset(last, i - count + 1));
  const v = t.map((_, i) => {
    const days = count - 1 - i;
    const cycle = 1 + 0.055 * Math.sin(days / 57) + 0.015 * Math.sin(days / (7 + n % 20)) + 0.004 * Math.sin(days * 4);
    return moneyRound(level * cycle / (1.08 + n % 9 / 100) ** (days / 365));
  });
  v[count - 1] = level;
  v[count - 2] = previous ?? (index ? moneyRound(level - index[4]) : v[count - 2]);
  const { returns, spans, high52, low52 } = computeReturns(t.map((date, i) => ({ t: date, v: v[i] })))!;
  return { ok: true, source: "Demo", symbol, currency: "INR", exchange: "Demo", name, first: t[0], last, count,
    last_value: level, returns, spans, high52, low52, t, v };
}
