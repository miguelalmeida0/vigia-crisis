# Vigia Cyber integration handoff

The target is the **newer dark Vigia build containing monitor.js, Care coverage, Operations, translation and the Cyber tab with Reports, Advisories, Watchlist and Review queue**. Keep that checkout as the source of truth. This branch is a working port on the earlier public operator console, based on feature/europe-crisis-monitor at abe29152fefafdbc914bfbcb9ddb8f09706fa686. Do not overwrite the newer app, replace its server, or roll back its care, translation, animation or performance work.

## What the user wants

Make Cyber a principal operational intelligence domain. Lead with changes to real evidence, incidents, consequences, exploited risks, Portugal and Europe, and measured activity. Preserve journalism as secondary evidence. Remove the Cyber exercise banner and associated drills. No mock records, simulations, decorative dots, fake live counters, attack arcs or inferred local impacts. Explain each date, unit, source and uncertainty. Respect the newer application's language settings, source-language verification and mobile layout.

## Get the code

From a separate directory run

    git clone --single-branch --branch feature/cyber-intelligence https://github.com/miguelalmeida0/vigia-crisis.git vigia-cyber-port
    cd vigia-cyber-port
    npm ci
    npm run local

Open http://127.0.0.1:4193/#/cyber with Node 22+, Python 3.10+ and curl. For a one-shot acquisition with the server stopped run python3 -B scripts/cyber/collect.py --once. Use one writer per data directory. No database or credentials needed for the public sources.

## Port in this order

1. Copy scripts/cyber/sources.py and collect.py into the same relative directory in the actual project. ROOT resolves to project/.tmp/cyber. Launch the collector once with the server and stop the process on shutdown. Persist that directory between restarts. Never serve the raw cache or commit it.
2. Port the GET /backend/api/cyber handler from apps/operator-console/public-server.mjs to the active server. It serves only snapshot.json with gzip and conditional refresh. Preserve the active app's authentication, host checks, CSP and read-only protections. Return 503 during first acquisition. Inspect schema 1 with feeds, rows, generated, network and radar. Source failure retains the previous successful snapshot. Snapshot time differs from provider publication date.
3. Reuse apps/operator-console/src/approved/data/cyber.js for filtering, matching and source definitions. Adapt apps/operator-console/src/approved/routes/cyber.js mountCyber(root) to the existing Cyber tab. It requires a container with class cy, an HTML escape function e from ../ui/html.js, and the scoped styles in apps/operator-console/styles/approved/cyber.css. Replace its hash handling with the host router, call the returned disposer on navigation, and map the --vg-* variables to the dark design tokens. The public.js and routes/public.js edits only show wiring for the old shell. Do not copy those over monitor.js.
4. Merge prior watchlist, review queue, cases, article links and source health with these records. The port currently uses browser localStorage vigia.cyber.desk.1 for exact matches, dependencies, case notes and status. It has no shared case sync. Keep existing data intact. Translate interface strings. Preserve original evidence. Never send local service names, inventory or notes to public feeds.
5. Prioritize material changes and dependent services in the opening view. Deep-link to evidence. Keep article publication, filing, estimated breach, detection, KEV addition and observation dates distinct. Record IDs deduplicate within a source and SEC amendments group by issuer and report date. Cross-source names alone cannot confirm a common incident. Do not label all rows as attacks.
6. Before release, test the actual project suite and desktop/mobile navigation, keyboard, filters, source failures, case persistence, exports, stale snapshots and chart drilldowns. Retain the newer project's performance limits. Check provider rights before commercial redistribution.

## Live checks in this workspace on 17 December 2026

The collector returned 1,852 CISA records, 1,781 historical baseline records, 429,432 current FIRST scores, 424,895 earlier scores, 3,031 Microsoft records, 1,234 Washington cyberattack notifications, 878 filtered HIBP records, 10 CERT-EU advisories, 85 European brief entries, 2 SEC filing groups and 30 ISC daily totals. Nine existing KEV rows differed from baseline. Three acquired a known ransomware association. Counts will change. No data snapshots are bundled.

The old public console overview rendered in Chromium at 1672, 1440, 1280, 1024, 768, 430, 390 and 320 px without detected horizontal overflow. Five existing public-route model tests passed. The final ISC view and comparison filter edits were syntax checked only. There was no end-to-end verification against the newer checkout.

## Remaining work and limits

- Cloudflare Radar is optional and unverified without CLOUDFLARE_RADAR_TOKEN. The default SANS ISC view uses reported packet totals, never successful attack counts. Separate today from completed days. Respect ISC CC BY-NC-SA and HIBP CC BY attribution.
- SEC covers a short configurable issuer list via VIGIA_CIKS and SEC_USER_AGENT. Configure a compliant contact and relevant issuers before production. Washington is a regional registry. Portugal filtering uses .pt domains and mentions in European briefs. It is not a national incident census. National partner feeds, licensed claims, authenticated inventory, geographic service relationships and cross-source adjudication are unfinished.
- CISA comparison uses the latest archived release at or before the 30-day cutoff. EPSS probability is global and prospective. Vendor enrichment covers only the latest monthly Microsoft document. Do not infer a breach from applicability. No sensitive personal breach data or leaked files.
- Improve alert ranking, automated regression coverage, source parser validation, per-provider retry behavior and handling of retired records before claiming production readiness. Preserve absent data as unavailable. The older port is not a deployment of the user's requested version.
