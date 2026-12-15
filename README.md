# NDC Supplier Feature Coverage Explorer

A read-only web app for the **NDC Supplier Feature Coverage** Google Sheets workbook. It shows which
NDC features each supplier supports and which the platform has implemented, as dashboards, an
XSD-style expandable hierarchy (**supplier → category → feature**), an interactive node graph,
supplier pages, a comparison matrix and a gap analysis.

The Google Sheet is the **single source of truth**. The app never writes to it, holds no copy in a
database, and picks up edits automatically (default: every 60 seconds).

It runs in two ways:

- **Server mode** (Docker / Node): a Next.js server reads the sheet every 60 seconds.
- **GitHub Pages mode**: a free, password-protected static site. A scheduled GitHub Action publishes
  the sheet **encrypted**; the browser decrypts it with the site password and then re-reads the
  link-shared sheet itself every 15 seconds while the page is open. See
  [GitHub Pages](#github-pages-password-protected-static-site).

- [Pages](#pages)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Connecting to the workbook](#connecting-to-the-workbook)
- [How the workbook is interpreted](#how-the-workbook-is-interpreted)
- [Excel export](#excel-export)
- [Synchronisation](#synchronisation)
- [Security](#security)
- [Testing](#testing)
- [Deployment](#deployment) (Docker, Node, GitHub Pages)
- [Project structure](#project-structure)
- [Architecture](docs/architecture.md)
- [Copyright](#copyright)

## Pages

| Route | What it shows |
| --- | --- |
| `/` Overview | Official workbook totals from the Overview tab (each reconciled against the rows), status breakdowns, implementation donut, coverage by category, supplier coverage bars, gaps by supplier, supported-vs-implemented scatter, supplier × category heatmap, workbook definitions. Every chart drills down. |
| `/explorer` Supplier Explorer | The XSD-style tree: suppliers → categories → features, with status chips, inline details and notes, filters, expand/collapse all. |
| `/graph` Interactive Graph | React Flow node graph with lazy expand/collapse, search & reveal, status filters, minimap, fit, fullscreen and breadcrumbs. Phones get the tree instead (with an option to open the graph anyway). |
| `/suppliers/<id>` | One supplier: stats, worksheet stats reconciliation, supplier notes, attention lists (supported-not-implemented, needs verification, unsupported, unknown), full category tree. |
| `/features` Feature Coverage | Each feature across all suppliers. |
| `/compare` Supplier Comparison | Side-by-side matrix with sticky headers, NDC / support / both modes, differences-only and missing-only views, CSV export. |
| `/gaps` Gap Analysis | Workbook-flagged gaps and review items, plus clearly labelled derived rules. |
| `/sync` Data Synchronization | Source, last success, errors, discovered tabs, parser warnings and the full reconciliation table. |

A right-hand **inspector** opens for any feature (`?inspect=<Tab>!<row>`, so links can be shared). It
shows every field, definitions, gap analysis, the same feature at other suppliers and a link that
opens **the exact row in Google Sheets**. Global search (<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>K</kbd> or
<kbd>/</kbd>), a supplier quick-selector, light/dark themes and a responsive layout are available on
every page. Filters live in the URL.

## Quick start

Requirements: Node.js 24+ and npm.

```bash
npm ci
cp .env.example .env.local        # then set GOOGLE_SHEETS_SPREADSHEET_ID (and credentials, see below)
npm run dev                        # http://localhost:3000
```

To try the app without Google access, use the synthetic fixture:

```bash
SHEETS_SOURCE=fixture npm run dev
```

## Configuration

All configuration is via environment variables (see [`.env.example`](.env.example)). Nothing is
hardcoded: supplier names, categories, features, statuses and totals all come from the workbook.

| Variable | Default | Purpose |
| --- | --- | --- |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | – (required) | ID from the sheet URL `…/spreadsheets/d/<ID>/edit`. |
| `SHEETS_SOURCE` | `auto` | `api`, `public`, `fixture`, or `auto` (= `api` when credentials are set, otherwise `public`). |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | – | Service-account key JSON, raw or base64. |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` / `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` | – | Alternative to the JSON (escape newlines as `\n`). |
| `GOOGLE_API_KEY` | – | Sheets API key (only for link-shared sheets). |
| `SYNC_INTERVAL_SECONDS` | `60` | Background refresh interval (10–3600). |
| `STALE_AFTER_SECONDS` | 3 × interval | When data is flagged as stale. |
| `BASIC_AUTH_USER` / `BASIC_AUTH_PASSWORD` | – | Optional HTTP Basic auth for the whole site. |
| `FIXTURE_PATH` | `tests/fixtures/workbook.json` | Workbook JSON for `SHEETS_SOURCE=fixture`. |

## Connecting to the workbook

### Option A – Service account (recommended for production)

The sheet can stay private; only the service account gets read access.

1. In Google Cloud, create (or pick) a project and **enable the Google Sheets API**.
2. Create a **service account** (no roles needed) and create a **JSON key** for it.
3. Open the workbook → **Share** → add the service account's email as **Viewer**.
4. Set `GOOGLE_SERVICE_ACCOUNT_JSON` (the JSON, or `base64 -w0 key.json`) and
   `GOOGLE_SHEETS_SPREADSHEET_ID`. With `SHEETS_SOURCE=auto` the API is used automatically.

The app requests only the `spreadsheets.readonly` scope. The JWT is signed on the server with Node's
`crypto`; credentials are never sent to the browser.

### Option B – Link sharing (no credentials)

`SHEETS_SOURCE=public` reads the tab list from the sheet's `htmlview` page and then downloads one CSV
export per tab. This **only works while the sheet is shared as "Anyone with the link can view"**, which
means anyone who has the link can read the data. Use it only if that is acceptable for this workbook,
and move to Option A when credentials are available. If link sharing is turned off, synchronisation
fails with a clear error and the last good data stays visible (flagged as stale).

## How the workbook is interpreted

The parser is driven by headers, not hardcoded positions:

- **Supplier tabs** are detected by a header row (within the first 30 rows) that contains **Area**
  and **Feature** columns. Other columns are matched by name (Supplier support, NDC status, Review,
  Details). Unknown extra columns are kept and shown. Columns may be reordered.
- **Overview tab**: a tab with a `Supplier` header row. KPI label/value pairs above it are shown as
  *official* totals; two-column rows after the table are shown as definitions.
- **Statistics** written in each tab (e.g. `Implemented | Partial | …` with values below) are kept as
  *sheet-reported* values and **reconciled** against counts recomputed from the rows, mirroring the
  workbook's COUNTIF formulas. Mismatches are shown on the dashboard and on `/sync`.
- **Free text** above a tab's header (except its name cell) is shown as a supplier note.
- **Status values are shown exactly as written.** Known values get colours and icons. An empty cell
  is shown as *Not specified*, which is kept distinct from *Unknown*. Any other value is shown verbatim
  with a neutral colour and reported on `/sync`. Nothing is guessed.
- **Supplier support** and **NDC implementation** are separate dimensions and are never merged.
  *Inferred* support is always visibly marked as inferred.
- Anything the app computes itself, such as *supported but not fully implemented* (support Supported
  or Inferred, NDC Partial or Not implemented), is labelled **Derived**. Numbers read from the workbook
  are labelled **Official**.
- Every feature keeps its tab, row number and a deep link to that row.

Check the parser against the live workbook at any time (read-only):

```bash
npm run verify:live   # reads .env.local, exits 1 if any workbook number disagrees with the rows
```

## Excel export

The **Excel Export** page (`/export`, also linked as **Excel** on each supplier page) creates `.xlsx`
files in the browser from the data on the site, for all suppliers, one supplier or any selection:

| Report | Contents |
| --- | --- |
| Items to update | One sheet per supplier listing checks whose supplier support or NDC status is Unknown or blank, or whose Review says Needs verification (optionally also Inferred support). Yellow columns to fill in, with dropdowns of the workbook's own values, and a Summary sheet. |
| All data | Every check with all columns exactly as written, a Suppliers sheet, the workbook Overview (all suppliers), and optionally one sheet per supplier. |
| Statistics | Summary (official Overview figures checked, or the selection compared with all suppliers), by supplier with coverage rank, by category, coverage and items-to-update matrices, support vs NDC status, feature coverage, review flags, rankings (2+ suppliers) and definitions. |

Figures are values computed at export time with the same rules as the site (no formulas), and each
is labelled as a workbook rule or a derived figure. The writer (`src/lib/export/`) has no
dependencies and writes every text value as text, so cell contents can never run as formulas.
`npm run report -- <items-to-update|all-data|statistics|all> [--suppliers id1,id2]` writes the same
files locally into `exports/` (gitignored).

## Synchronisation

- A background job (started from `instrumentation.server.ts`) reads the whole workbook every
  `SYNC_INTERVAL_SECONDS`. Concurrent refreshes are merged into one.
- Requests retry with exponential backoff and jitter, and honour `Retry-After` on 429. Permission or
  configuration errors are not retried.
- A **failed refresh never replaces the last good data**. The UI shows *Sync failed* or *Stale data*
  instead of presenting old data as current.
- The dataset version is a hash of the content, so browsers re-download only when something changed
  (`/api/dataset` supports `ETag` / `304`). Clients poll the small `/api/sync` status endpoint.
- The refresh button forces a re-read, rate-limited to once every 10 seconds per server.

## Security

- **There is no sign-in for now.** Run the app only on an internal network or behind your VPN or SSO
  proxy. For a quick barrier, set `BASIC_AUTH_USER` and `BASIC_AUTH_PASSWORD`. `src/proxy.server.ts` is
  the single place to plug in SSO later. (GitHub Pages mode has its own password screen, below.)
- Strictly read-only: there are no write endpoints, and the Google scope is read-only.
- Google credentials are server-side only. The browser talks only to this app's own API.
- Security headers on every response: CSP (`default-src 'self'`, `frame-ancestors 'none'`),
  `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS,
  `noindex`. `X-Powered-By` is off.
- Manual refresh (`POST /api/sync`) rejects cross-origin requests.
- CSV exports neutralise spreadsheet formula injection.
- `.env*` files are gitignored and excluded from the Docker build context and image.

## Testing

| Command | What it does |
| --- | --- |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Vitest unit tests: parsing, header/tab discovery, edge cases, metrics and reconciliation, filters, search, graph model and layout, comparison and CSV, retry/backoff, sync state machine, config, source adapters, Basic auth |
| `npm run e2e` | Playwright against the production standalone server in fixture mode, on desktop and mobile viewports, with axe accessibility checks. Includes a live-update test that edits the source file and waits for the UI to change. Run `npm run build` first. |
| `npm run verify:live` | Reconciles the real workbook (needs access). |
| `npm run export:data` | GitHub Pages mode: reads the sheet and writes the encrypted snapshot to `public/data/` (needs `SITE_PASSWORD`). |
| `npm run build:static` | GitHub Pages mode: static export to `out/` (set `NEXT_PUBLIC_BASE_PATH`, e.g. `/ndc-supplier-feature-explorer`). |
| `npm run serve:static -- /<base-path>` | Serves `out/` locally the way GitHub Pages does. |

Tests never use the real workbook. They use a synthetic fixture
([`tests/fixtures/workbook.ts`](tests/fixtures/workbook.ts), regenerated with `npm run fixture`).
To run e2e with an installed browser instead of Playwright's Chromium: `PW_CHANNEL=chrome npm run e2e`.

## Deployment

### Docker

```bash
docker build -t ndc-supplier-feature-explorer .
docker run -d -p 3000:3000 \
  -e GOOGLE_SHEETS_SPREADSHEET_ID=<id> \
  -e GOOGLE_SERVICE_ACCOUNT_JSON="$(base64 -w0 key.json)" \
  --name ndc-explorer ndc-supplier-feature-explorer
```

The image uses Next.js standalone output, runs as a non-root user, contains no `.env` files and has
a `HEALTHCHECK` on `/api/health`. Provide configuration at runtime through your platform's secret
store.

### Node

```bash
npm ci && npm run build
node scripts/prepare-standalone.mjs      # copies static assets next to server.js
PORT=3000 node .next/standalone/server.js
```

The sync job keeps its state in memory, so run **one instance**, or accept that each instance syncs
on its own (that is safe because everything is read-only).

### GitHub Pages (password-protected static site)

[`.github/workflows/pages.yml`](.github/workflows/pages.yml) runs every 10 minutes, on every push to
`main`, and on demand (**Actions → Publish to GitHub Pages → Run workflow**). Each run:

1. reads the workbook (read-only) with the same parser as the server,
2. encrypts the validated dataset with `SITE_PASSWORD` (AES-256-GCM, key from PBKDF2-SHA256 with
   600,000 iterations and a random salt, gzip before encryption) into `data/dataset.enc.json`,
3. writes `data/meta.json` with only the content hash, the fetch time and the schedule,
4. builds the static app (`output: "export"`) and deploys it to Pages.

In the browser, a password screen decrypts the snapshot with Web Crypto. The password stays in the
tab (or in this browser if **Remember on this device** is ticked) until **Lock** is pressed. Supplier
pages use `/supplier/?id=…`, so no supplier name appears in a public file path.

**Live updates.** When the snapshot was made from the link-shared export, the unlocked page then
reads the sheet directly from Google (the same read-only CSV export, no credentials; Google allows
these requests from any origin) and swaps in the new data when the content changes:

- one read covers every tab and takes a few seconds; the next starts 15 seconds after the last one
  ends, so edits appear within about 20 seconds. Faster polling is not offered: every read is ~40
  requests to Google, which throttles clients that poll aggressively.
- reads pause while the tab is hidden, back off on errors (honouring `Retry-After`) and stop when the
  site is locked. The snapshot is shown first and stays shown if live reads fail; data is marked
  stale when no read has succeeded for 2 minutes.
- the spreadsheet ID comes from the decrypted snapshot, so it never appears in a public file.
- If the sheet is not link-shared (service-account setup), live reads are skipped and open pages
  check `meta.json` every minute for a newer snapshot instead.

Setup: repository **Settings → Pages → Source: GitHub Actions**, and these Actions secrets:

| Secret | Required | Purpose |
| --- | --- | --- |
| `SITE_PASSWORD` | yes | Password for the site; encrypts the data. Change it and re-run the workflow to rotate. |
| `GOOGLE_SHEETS_SPREADSHEET_ID` | yes | The workbook ID. |
| `GOOGLE_SERVICE_ACCOUNT_JSON` or `GOOGLE_API_KEY` | no | Without them the sheet must stay shared as "anyone with the link". |

What to know about this mode:

- **The password is the only protection.** The site, its code and the encrypted file are public, so
  anyone can download the file and guess passwords offline. Use a long random passphrase (for example
  five or more random words). There is one shared password and no per-user access or audit log.
- Snapshots are not instant: GitHub may start scheduled runs hours late, and Pages caches files for
  a few minutes. Without live reads the UI shows the snapshot time and marks data older than an hour
  as stale.
- GitHub Pages cannot send custom headers, so the CSP and other headers from server mode do not
  apply. Pages are `noindex` and `robots.txt` disallows crawling.
- The repository's Actions logs are public. The export step prints no workbook content, names,
  counts or error details; run `npm run verify:live` locally to diagnose a failure.
- GitHub pauses scheduled workflows in public repositories after 60 days without activity; re-enable
  the workflow under **Actions** if that happens.
- Route handlers, the proxy and instrumentation are named `*.server.ts`, which only the server build
  includes (`pageExtensions` in `next.config.ts`).

## Project structure

```
src/
  app/                 Next.js routes (pages + /api/dataset, /api/sync, /api/health)
  components/          UI: shell (layout, search, inspector, sync badge), views (one per page),
                       explorer tree, graph, charts, status chips, primitives
  lib/domain/          Pure, tested logic: schema (Zod), parse, status, metrics, filters,
                       search, graph model/layout, comparison
  lib/client/          Data hooks (TanStack Query), URL state, providers, static snapshot loader
  lib/crypto.ts        Snapshot encryption (GitHub Pages mode)
  lib/runtime.ts       Server vs static mode, supplier links
  server/              Config, sync manager, retry, Google sources (api, public, fixture)
  proxy.server.ts      Optional Basic auth (single hook point for SSO)
scripts/               verify-live, make-fixture, prepare-standalone,
                       export-static-data, build-static, serve-static (GitHub Pages mode)
tests/                 unit (Vitest), e2e (Playwright), fixtures (synthetic workbook)
docs/architecture.md   Architecture and data-flow diagrams
```

Built with Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, React Flow, Recharts,
TanStack Query, Zod, Radix UI, cmdk and lucide icons.

## Copyright

Copyright © 2026 Ahmed Soliman. All rights reserved. See [LICENSE](LICENSE). The notice is shown in
the site footer, on the password screen and in every exported Excel file.
