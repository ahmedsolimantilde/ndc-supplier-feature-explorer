# Architecture

## Goals, in priority order

Data accuracy → security → user experience → maintainability → performance → scalability.

## System context

```mermaid
flowchart LR
  subgraph Google
    GS[(Google Sheets<br/>NDC Supplier Feature Coverage)]
  end
  subgraph Server["Next.js server (single process)"]
    SRC[Source adapter<br/>api · public · fixture]
    PARSE[Parser + Zod validation]
    SYNC[SyncManager<br/>in-memory snapshot]
    API["/api/dataset · /api/sync · /api/health"]
  end
  subgraph Browser
    UI[React UI<br/>TanStack Query cache]
  end
  GS -- "read-only<br/>(Sheets API v4 or CSV export)" --> SRC
  SRC --> PARSE --> SYNC --> API
  API -- "JSON + ETag" --> UI
  UI -. "poll status / force refresh" .-> API
```

Only the server talks to Google. The browser receives the normalised dataset as JSON and never sees
credentials.

## Data flow

```mermaid
sequenceDiagram
  autonumber
  participant T as Interval timer
  participant M as SyncManager
  participant S as Source adapter
  participant G as Google Sheets
  participant C as Browser
  T->>M: sync("interval")
  M->>S: fetch workbook (deduplicated)
  S->>G: tab list + values (retry / backoff / Retry-After)
  G-->>S: rows per tab
  S-->>M: RawWorkbook {sheets: [{title, gid, rows}]}
  M->>M: buildDataset → Zod validate → content hash
  alt content changed
    M->>M: replace snapshot, new version
  else unchanged
    M->>M: keep snapshot, update fetchedAt
  end
  C->>M: GET /api/sync (every 15 s; every 2 s while syncing)
  M-->>C: status {state, version, lastSuccessAt, …}
  C->>M: GET /api/dataset (only when version changed; If-None-Match)
  M-->>C: 200 dataset or 304
```

## Sync states

```mermaid
stateDiagram-v2
  [*] --> initializing
  initializing --> up_to_date: first load ok
  initializing --> failed: first load fails (no data yet)
  up_to_date --> syncing: interval / manual refresh
  syncing --> up_to_date: ok
  syncing --> failed: error (last good snapshot kept)
  failed --> syncing: next interval
  up_to_date --> stale: no success for STALE_AFTER_SECONDS
  stale --> syncing
```

`live` is true only when the state is up to date (or syncing) and the data is not stale. The UI never
shows stale or failed data as current.

## Parsing model

```mermaid
flowchart TD
  RW[RawWorkbook] --> T{for each visible tab}
  T -->|header row has Area + Feature| SUP[Supplier tab]
  T -->|header row has 'Supplier'| OV[Overview tab]
  T -->|neither| UN[Listed as unrecognised + warning]
  SUP --> COLS[Map columns by header name<br/>extra columns kept]
  SUP --> STATS[Stats block above header<br/>= sheet-reported values]
  SUP --> NOTES[Other text above header<br/>= supplier notes]
  COLS --> ROWS[Feature rows<br/>raw value + normalised kind<br/>source tab, row and deep link]
  OV --> KPI[Official KPIs]
  OV --> TABLE[Per-supplier table]
  OV --> DEFS[Definitions]
  ROWS & STATS & KPI & TABLE --> REC[Reconciliation<br/>recomputed vs written]
```

Key rules:

- Raw strings are always preserved. Normalisation adds a `kind` for colour and filtering, but unknown
  values become `other` and are shown verbatim, never mapped to a guess.
- Empty is `unspecified`, which is distinct from the workbook's explicit `Unknown`.
- Duplicate features, rows without a feature name, rows without an area, missing columns, name/tab
  mismatches and unrecognised values all become **issues** shown on `/sync`. The parser never drops
  data silently.
- The dataset `version` is a hash of the parsed content, independent of fetch time.

## Client

- `useSyncStatus` polls `/api/sync`; `useDataset` refetches `/api/dataset` only when the server version
  differs from the cached one.
- `buildModel` derives lookup maps once per dataset version: suppliers by id, features by supplier,
  a feature × supplier matrix, summaries and a search index.
- URL state: filters (`q`, `support`, `ndc`, `review`, `area`, `supplier`, `gaps`), the inspector
  (`inspect=<Tab>!<row>`), graph focus (`focus=<supplier>`) and comparison selections are all in the
  URL, so every view can be shared.
- The graph builds only the expanded branches (`buildGraph`) and lays them out with a deterministic
  left-to-right tree layout (`treeLayout`) that keeps workbook order. A node-count guard prevents
  expanding too much at once.

## Security boundaries

| Concern | Control |
| --- | --- |
| Credentials | Environment variables only, server-side; `.env*` gitignored and excluded from the image |
| Google access | `spreadsheets.readonly` scope; no write code paths |
| Browser | CSP `default-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`, nosniff, HSTS, `noindex` |
| Mutations | None, except `POST /api/sync` (re-read only), which is same-origin checked and throttled |
| Access control | None by default (internal network only); optional Basic auth in `src/proxy.server.ts`; SSO hook point |
| Exports | CSV formula-injection neutralised |

## GitHub Pages mode

```mermaid
flowchart LR
  GS[(Google Sheet)] -->|read-only, every ~10 min| GA[GitHub Action<br/>export:data]
  GA -->|AES-256-GCM, key = PBKDF2 of SITE_PASSWORD| ENC[data/dataset.enc.json]
  GA --> META[data/meta.json<br/>hash + time only]
  GA -->|build:static| SITE[Static app]
  ENC & META & SITE --> PAGES[GitHub Pages]
  PAGES --> B[Browser]
  B -->|password, Web Crypto| D[Decrypted dataset in memory]
  B -->|poll every 60 s| META
```

The static build swaps the data hooks for `src/lib/client/static-data.ts`; everything after the
dataset (metrics, search, graph, views) is the same code as server mode. The password is the only
access control and the encrypted file is public, so security rests on the password's strength.

## Scaling notes

The snapshot lives in process memory. That suits one instance with a workbook of this size
(about 40 tabs and a few thousand rows; a full sync takes a few seconds over the public export). To
run several replicas, either accept independent syncs per instance (safe, since everything is
read-only) or move the snapshot into a shared cache. The `SyncManager` interface is small enough to
swap in another store.
