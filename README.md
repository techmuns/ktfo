# Kapil Trust Family Office

Run `npm ci` and `npm run dev` to start the dashboard. Use `npm run build` for the static site.

## Demo portfolio

The build adds synthetic records when `src/data/glowData.ts` starts with the
`KAPIL_TRUST_DEMO_SNAPSHOT` marker and `public/audit/manifest.json` is empty.
The header shows **Demo data**. Investment dates, valuations, trades, gains,
prices and statements are illustrative. The examples reuse names and holdings
from the existing sample book.

Open `/private-market?show=both` for companies and funds. Expand an investment
to see its folios, or open the document icon to inspect its sample statements.
**Generate report** exports the current selection in INR, including all associated
transactions and valuations. Starred brands and strategy edits stay in this
browser. **Capital accounts & calls** opens the original commitments view.

The build writes sample documents under `public/views/<revision>/` and leaves
the input archive unchanged. Rebuilding with a populated archive or an unmarked
book disables the synthetic overlay. To disable it manually, run
`KTFO_DEMO=0 npm run build`. This leaves the underlying snapshot in place.
Use a clean build directory when switching datasets so old static files stay
out of the deployment.

Run `ONLY="demo investments" npm run test:family` on the demo snapshot to check
the cash flows, valuations, returns, scope totals and statement links.
