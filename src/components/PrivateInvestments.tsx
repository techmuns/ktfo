import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, FileDown, FileText, Star, X } from "lucide-react";
import { type Investment } from "@/data/demoBook";
import { usePortfolio } from "@/context/PortfolioContext";
import { fmtDate, fmtNum, fmtPct, changeColor } from "@/lib/format";
import { investmentReturn, investmentSections, privateReport, summarize, type InvestmentGroup } from "@/lib/demoInvestments";
import { returnMeasureDef, type ReturnMeasure } from "@/lib/analytics";
import { sortRows, useTableView, type Accessor } from "@/lib/tableView";
import { stockHref } from "@/lib/auditFormulas";
import { TreeNameCell, TreeSectionCell, TREE_ROW, useExpanded, rowToggle, ExpandAllButton } from "./TreeTable";
import { SortHeader, Tr } from "./SortHeader";
import { EditColumns } from "./EditColumns";
import { SearchInput } from "./SearchInput";
import { useViewParam } from "./ViewToggle";
import { ReturnMeasureSelect, useReturnMeasures } from "./ReturnMeasureSelect";

const tabs = [
  { key: "funds", label: "By legal name" }, { key: "brands", label: "By brand" },
  { key: "transactions", label: "Transactions" }, { key: "history", label: "History" },
  { key: "watchlist", label: "Watchlist" },
] as const;
const types = [
  { key: "companies", label: "Companies" }, { key: "funds", label: "Funds" }, { key: "both", label: "Both" },
] as const;
const hints = {
  xirr: "Annualised return on dated investments, gross distributions and closing value. Excludes holdings carried at cost.",
  absolute: "Total value and gross distributions divided by cash invested, less one.",
  cagr: "Annualised growth for a single initial payment without later cash flows.",
  ytd: "Modified Dietz return since the preceding December close.",
  calendar: "Modified Dietz return over the last complete calendar year.",
  auto: "XIRR on holdings with dated cash flows and a valuation.",
};
const topLabel = (col: string, brand: boolean) => ({
  name: brand ? "Brand" : "Legal name", docs: "Documents", strategy: "Strategy", entry: "Date of investment",
  date: "As of", cost: "Cost", value: "Value", units: "Units", wc: "Weight at cost", wv: "Weight at value",
  pnl: "Unrealised P&L", multiple: "MOIC", sector: "Sector", committed: "Committed", uncalled: "Still to call", distributions: "Distributed",
  cash: "Cash flow", type: "Type", owner: "Owner", folio: "Folio", when: "Date", price: "Price / unit", basis: "Basis",
} as Record<string, string>)[col] ?? (col === "auto" ? "XIRR" : returnMeasureDef(col as ReturnMeasure).tag);
const range = (dates: string[]) => dates[0] === dates[dates.length - 1] ? fmtDate(dates[0])
  : <>{fmtDate(dates[0])} →<br />{fmtDate(dates[dates.length - 1])}</>;
const segment = (active: boolean) => "whitespace-nowrap rounded px-2 py-1.5 text-xs font-medium ring-focus " +
  (active ? "bg-champagne-500 text-ink-950" : "text-slate-400 hover:bg-ink-700/50 hover:text-slate-100");
const control = "inline-flex flex-wrap items-center gap-0.5 rounded-md border border-ink-600 bg-ink-800/60 p-0.5";
const numberCell = "px-2.5 py-2.5 text-right whitespace-nowrap tabular-nums";
const linkStyle = "inline-flex items-center gap-1 rounded text-champagne-400 hover:underline ring-focus";
const count = (n: number, label: string) => n + " " + label + (n === 1 ? "" : "s");

function Documents({ group, close }: { group: InvestmentGroup; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onClose={close} className="m-auto w-[min(92vw,34rem)] rounded-2xl border border-ink-600 bg-ink-900 p-6 text-slate-100 shadow-card backdrop:bg-black/40">
    <div className="flex items-start justify-between gap-3">
      <div><p className="label-xs mb-1 text-champagne-400">Demo documents</p><h2 className="h-section">{group.name}</h2></div>
      <button className="btn-ghost p-1.5" aria-label="Close documents" onClick={close}><X size={16} /></button>
    </div>
    {group.rows.map(r => <div key={r.id} className="mt-4 border-t border-ink-700 pt-3">
      <p className="mb-2 text-sm font-medium">{r.account.owner} · {r.account.accountNo}</p>
      <div className="flex flex-wrap gap-3 text-sm">
        {["Holdings", "Activity", "Valuations"].map(sheet => {
          const params = new URLSearchParams({ file: "demo-" + r.account.accountId + "-investor-report",
            sheet, eq: sheet === "Holdings" ? r.position.security : r.legal });
          return <Link key={sheet} className={linkStyle} to={"/audit?" + params}><FileText size={14} />{sheet}</Link>;
        })}
      </div>
    </div>)}
  </dialog>;
}

type Preferences = { watched: string[]; notes: Record<string, string> };
const localKey = "ktfo:demo:investments:v1";
function preferences(): Preferences {
  try {
    const p = JSON.parse(localStorage.getItem(localKey) ?? "null");
    if (Array.isArray(p?.watched) && p.notes && typeof p.notes === "object") return p;
  } catch { /* Private browsing can disable storage. */ }
  return { watched: ["Zepto", "Integris", "DrinkPrime", "StockGro", "Everest Fleet", "Onix Renewable", "StayVista", "InCred"], notes: {} };
}

export function PrivateInvestments({ investments }: { investments: Investment[] }) {
  const { fmtFromBase } = usePortfolio();
  const money = (n: number | null) => fmtFromBase(n, { compact: true });
  const [tab, selectTab] = useViewParam(tabs, {}, "view");
  const [show, setShow] = useViewParam(types, {}, "show");
  const [query, setQuery] = useState("");
  const [prefs, setPrefs] = useState(preferences);
  const [notice, setNotice] = useState("");
  const [exporting, setExporting] = useState(false);
  const [documents, setDocuments] = useState<InvestmentGroup | null>(null);
  const [saved, setMeasures, source] = useReturnMeasures("private-market");
  const measures: ReturnMeasure[] = source === "default" ? ["xirr"] : saved;
  const expanded = useExpanded();
  const collapsed = useExpanded();
  const history = tab === "history", transactions = tab === "transactions", brand = tab === "brands";
  const activity = history || transactions;
  const peek = (r: Investment) => prefs.notes[r.brand] ?? r.strategy;
  const update = (next: Preferences) => {
    setPrefs(next);
    try { localStorage.setItem(localKey, JSON.stringify(next)); }
    catch { setNotice("Changes are available only while this page stays open."); }
  };
  const search = query.toLowerCase().trim();
  const matched = useMemo(() => investments.filter(r =>
    (show === "both" || (show === "funds") === r.fund) &&
    (!search || [r.legal, r.brand, r.account.owner, r.account.accountNo, r.position.security, r.position.sector,
      r.account.provider, prefs.notes[r.brand] ?? r.strategy].join(" ").toLowerCase().includes(search))
  ), [investments, show, search, prefs.notes]);
  const watched = matched.filter(r => prefs.watched.includes(r.brand));
  const rows = tab === "watchlist" ? watched : matched;
  const sections = investmentSections(rows, brand);
  const all = summarize("Total", rows);
  const keys = sections.flatMap(s => s.groups.map(g => s.id + "|" + g.name));
  const allOpen = keys.length > 0 && keys.every(expanded.isOpen) && sections.every(s => !collapsed.isOpen(s.id));
  const columns = ["name", "docs", "strategy", "entry", "date", "value", "units", "cost", ...measures,
    "wc", "wv", "pnl", "multiple", "sector", "committed", "uncalled", "distributions"];
  const positions = useTableView("ktfo-investments", columns, {
    manualEditor: true, optional: ["pnl", "multiple", "sector", "committed", "uncalled", "distributions"],
  });
  const txn = useTableView("ktfo-activity", ["when", "name", "owner", "folio", "type", "units", "price", "cash"], { manualEditor: true });
  const marks = useTableView("ktfo-marks", ["when", "name", "owner", "folio", "basis", "units", "cost", "value", "price", "pnl"], { manualEditor: true });
  const view = history ? marks : transactions ? txn : positions;
  const labels = Object.fromEntries(view.columns.map(c => [c, { label: topLabel(c, brand) }]));
  const activityRows = activity ? rows.flatMap(r => (history ? r.history : r.flows).map(event => ({
    r, when: event.date, name: r.legal, owner: r.account.owner, folio: r.account.accountNo,
    type: "type" in event ? event.type : "", basis: r.position.valuedAtCost ? "Held at cost" : "Valued",
    units: event.units || null, price: event.units ? ("cash" in event ? -event.cash : event.value) / event.units : null,
    cash: "cash" in event ? event.cash : null, cost: "cost" in event ? event.cost : null,
    value: "value" in event ? event.value : null, pnl: "cost" in event && !r.position.valuedAtCost ? event.value - event.cost : null,
  }))) : [];
  const sortActivity = Object.fromEntries(view.columns.map(c => [c, (event: typeof activityRows[number]) =>
    event[c as Exclude<keyof typeof event, "r">]]));
  const sortBy: Record<string, Accessor<InvestmentGroup>> = {
    name: g => g.name, docs: g => g.rows.length, strategy: g => peek(g.rows[0]), entry: g => g.dates[0],
    date: g => g.asOf[g.asOf.length - 1], cost: g => g.cost, value: g => g.value, units: g => g.units,
    wc: g => g.cost, wv: g => g.value, pnl: g => g.pnl, multiple: g => g.multiple,
    sector: g => g.rows[0].position.sector, committed: g => g.committed, uncalled: g => g.uncalled,
    distributions: g => g.distributions,
  };
  for (const m of measures) sortBy[m] = g => investmentReturn(g, m);
  const groupCells = (g: InvestmentGroup, first: ReactNode, summary = false) => {
    const r = g.rows[0];
    const single = new Set(g.rows.map(i => i.position.securityKey)).size === 1;
    const star = prefs.watched.includes(r.brand);
    const title = (star ? "Remove " : "Add ") + r.brand + (star ? " from watchlist" : " to watchlist");
    const cell = (col: string, value: ReactNode, style = numberCell) => <td key={col} data-col-cell={col} className={style}>{value}</td>;
    const amount = (col: string, n: number | null) => cell(col, <span title={fmtFromBase(n)}>{money(n)}</span>);
    return [
      first,
      cell("docs", !summary && <div className="flex items-center justify-center gap-2">
        <button className={linkStyle} onClick={() => setDocuments(g)} aria-label={"Documents for " + g.name}>
          <FileText size={14} />{g.rows.length * 3}
        </button>
        <button onClick={() => update({ ...prefs, watched: star ? prefs.watched.filter(b => b !== r.brand) : [...prefs.watched, r.brand] })}
          aria-label={title} aria-pressed={star} title={title} className={star ? "text-champagne-400" : "text-slate-500 hover:text-champagne-400"}>
          <Star size={15} fill={star ? "currentColor" : "none"} />
        </button>
      </div>),
      cell("strategy", !summary && <textarea aria-label={"Strategy for " + g.name} title="Saved by brand in this browser"
        className="block w-full min-w-[164px] resize-y rounded border border-ink-700 bg-ink-800/40 px-2 py-1 text-[12px] leading-4 text-slate-300 ring-focus"
        rows={2} value={peek(r)} onChange={e => update({ ...prefs, notes: { ...prefs.notes, [r.brand]: e.target.value } })} />, "w-[220px] px-2 py-1.5"),
      cell("entry", range(g.dates)), cell("date", range(g.asOf)),
      amount("value", g.value), cell("units", single && !summary ? fmtNum(g.units, 3) : "—"), amount("cost", g.cost),
      ...measures.map(m => {
        const pct = investmentReturn(g, m);
        return cell(m, pct == null ? <span className="text-xs text-slate-500" title={g.multiple == null ? "No independent valuation" : hints[m]}>
          {g.multiple == null ? "At cost" : "—"}</span> :
          <span className={changeColor(pct)} title={hints[m]}>{fmtPct(pct, { decimals: 1, sign: true })}</span>);
      }),
      cell("wc", fmtPct(g.cost / all.cost * 100, { decimals: 1 })), cell("wv", fmtPct(g.value / all.value * 100, { decimals: 1 })),
      amount("pnl", g.pnl), cell("multiple", g.multiple == null ? "—" : g.multiple.toFixed(2) + "×"),
      cell("sector", !summary && r.position.sector), amount("committed", g.committed || null),
      amount("uncalled", g.committed ? g.uncalled : null), amount("distributions", g.distributions),
    ];
  };
  const exportReport = async () => {
    setExporting(true);
    try { await privateReport(rows, peek, prefs.watched); }
    catch { setNotice("The report could not be generated. Please retry."); }
    finally { setExporting(false); }
  };
  const numTrades = matched.reduce((n, r) => n + r.flows.length, 0);
  return <div className="card mt-5" data-investments>
    <div className="flex flex-wrap items-center gap-1.5 px-3 py-3">
      <div className="mr-auto flex flex-wrap items-center gap-2">
        <h2 className="h-section">Private market</h2>
        <div className={control} role="tablist" aria-label="Private investments">
          {tabs.map(t => <button key={t.key} className={segment(t.key === tab)} role="tab" aria-selected={tab === t.key}
            data-pm-view={t.key} onClick={() => selectTab(t.key)}>{t.label}
            {t.key === "transactions" && " " + numTrades}
            {t.key === "watchlist" && " " + new Set(watched.map(r => r.brand)).size}
          </button>)}
        </div>
      </div>
      <button className="btn-primary inline-flex items-center gap-1.5 px-3 py-2 text-xs disabled:opacity-50" onClick={exportReport}
        title="Download the filtered folios, transactions and valuation history in INR" disabled={exporting || !rows.length}>
        <FileDown size={15} />{exporting ? "Generating…" : "Generate report"}
      </button>
      <EditColumns view={view} labels={labels} />
      <SearchInput value={query} onChange={setQuery} placeholder="Search investments" className="w-52 max-w-full" />
      <div className={control} role="group" aria-label="Investment type">{types.map(t =>
        <button key={t.key} aria-pressed={show === t.key} data-pm-show={t.key} className={segment(t.key === show)}
          onClick={() => setShow(t.key)}>{t.label}</button>)}</div>
      {!activity && <>
        <ReturnMeasureSelect measures={measures} onChange={setMeasures} hints={hints} source={source} />
        <ExpandAllButton allOpen={allOpen} onClick={() => { collapsed.setMany(sections.map(s => s.id), false); expanded.setMany(keys, !allOpen); }} />
      </>}
    </div>
    {notice && <p role="status" className="px-4 pb-2 text-sm text-amber-400">{notice}</p>}
    <div className="overflow-auto rounded-b-2xl" style={{ maxHeight: "68vh" }}>
      <table className="w-full text-[13px] text-slate-300" data-pm-table={tab}>
        <thead className="sticky top-0 z-10 bg-ink-800 text-slate-400">
          <Tr view={view}>{view.columns.map(col => <SortHeader key={col} col={col} view={view} pad="px-2 py-3"
            align={["name", "strategy", "owner", "type", "basis"].includes(col) ? "left" : "right"}
            title={hints[col as ReturnMeasure]} className={col === "name" ? "min-w-[248px]" : ""}>{labels[col].label}</SortHeader>)}</Tr>
        </thead>
        <tbody>
          {activity ? sortRows(activityRows, view.sort ?? { col: "when", dir: "desc" }, sortActivity).map((e, i) =>
            <Tr key={i} view={view} data-investment-event>
              {view.columns.map(c => {
                const v = e[c as Exclude<keyof typeof e, "r">];
                return <td key={c} className={["name","owner","type","basis"].includes(c) ? "px-3 py-2" : numberCell}>
                  {c === "when" ? fmtDate(e.when) : c === "name" ? <Link className="font-medium hover:underline" to={stockHref(e.r.position.securityKey)}>{e.name}</Link>
                    : typeof v !== "number" ? v ?? "—" : c === "units" ? fmtNum(v, 3) :
                      <span className={c === "cash" || c === "pnl" ? changeColor(v) : ""} title={fmtFromBase(v)}>{c === "price" ? fmtFromBase(v) : money(v)}</span>}
                </td>;
              })}
            </Tr>) : sections.map(s => <Fragment key={s.id}>
            <Tr view={view} className={TREE_ROW.section + " font-semibold"} data-investment-section={s.id}
              {...rowToggle(() => collapsed.toggle(s.id))}>
              {groupCells(s.summary, <TreeSectionCell key="name" title={s.title} open={!collapsed.isOpen(s.id)}
                onToggle={() => collapsed.toggle(s.id)} sub={count(s.groups.length, "investment") + " · " + count(s.summary.rows.length, "folio")} />, true)}
            </Tr>
            {!collapsed.isOpen(s.id) && sortRows(s.groups, view.sort, sortBy).map(g => {
              const id = s.id + "|" + g.name;
              const open = expanded.isOpen(id);
              const r = g.rows[0], toggle = () => expanded.toggle(id);
              const single = new Set(g.rows.map(i => i.position.securityKey)).size === 1;
              return <Fragment key={id}>
                <Tr view={view} className={TREE_ROW.parent} {...rowToggle(toggle)} data-investment={g.name} data-value={g.value}>
                  {groupCells(g, <TreeNameCell key="name" depth={0} title={<>{g.name} {single &&
                    <Link className="inline-block align-middle text-slate-500 hover:text-champagne-400" to={stockHref(r.position.securityKey)}
                      aria-label={"Open " + g.name}><ArrowUpRight size={14} /></Link>}</>}
                    sub={[brand ? r.position.sector : r.brand !== g.name ? r.brand : "", count(g.rows.length, "folio")].filter(Boolean).join(" · ")}
                    open={open} onToggle={toggle} toggleLabel={(open ? "Collapse " : "Expand ") + g.name} />)}
                </Tr>
                {open && g.rows.map((row, index) => <Tr key={row.id} view={view} className={TREE_ROW.child} data-investment-folio={row.id}>
                  {groupCells(summarize(row.account.owner, [row]), <TreeNameCell key="name" depth={1} last={index === g.rows.length - 1}
                    title={<Link className="hover:underline" to={stockHref(row.position.securityKey)}>{row.account.owner} · {row.account.accountNo}</Link>}
                    sub={brand ? row.legal : row.account.provider} />)}
                </Tr>)}
              </Fragment>;
            })}
          </Fragment>)}
        </tbody>
        {!activity && rows.length > 0 && <tfoot><Tr view={view} className={TREE_ROW.total + " font-semibold"}>
          {groupCells(all, <td key="name" className="p-3">{query ? "Filtered total" : tab === "watchlist" ? "Watchlist total" : show === "both" ? "Private market total" : show === "funds" ? "Funds total" : "Companies total"}</td>, true)}
        </Tr></tfoot>}
      </table>
      {!rows.length && <p className="p-8 text-center text-sm text-slate-400">
        {tab === "watchlist" && !query ? "Use the star beside a holding to add it to this watchlist." : "No matching investments in this selection."}
      </p>}
    </div>
    {documents && <Documents group={documents} close={() => setDocuments(null)} />}
  </div>;
}
