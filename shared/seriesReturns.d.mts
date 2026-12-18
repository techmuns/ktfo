import type { HorizonKey, Point } from "../src/lib/series";

export function closeOnOrBefore(points: Point[], targetMs: number): Point | null;
export const HORIZONS: { key: HorizonKey; label: string; back: (ms: number) => number | null; annualised: boolean }[];
export function computeReturns(points: Point[], kind?: "price" | "yield", frequency?: string): {
  asOf: string;
  last: number;
  returns: Record<HorizonKey, number | null>;
  spans: Partial<Record<HorizonKey, [string, string]>>;
  high52: number | null;
  low52: number | null;
} | null;
