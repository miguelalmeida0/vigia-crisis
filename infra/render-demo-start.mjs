// Render start command for the ISOLATED VIGIA PORTFOLIO DEMO service.
//
// This is a sibling of infra/render-live-start.mjs, not a modification of it.
// It runs the exact same real API server and PostGIS migration path
// production uses, against a completely separate database that only this
// service is ever configured to reach — then seeds a clearly labelled
// synthetic scenario (see scripts/seed_demo_portfolio_scenario.mjs) through
// VIGIA's own governed domain import paths before opening the public gateway.
//
// It refuses to start unless the target database is explicitly confirmed as
// an isolated demo database (VIGIA_DEMO_CONFIRM=SYNTHETIC_DEMO_ONLY) and its
// connection string does not match a known production identifier.
//
// PORT BINDING: Render kills a web service that never opens its assigned
// $PORT within its port-scan window. Earlier versions of this script bound
// $PORT only after migration + seeding + API readiness — a slow or stuck
// bootstrap step got the whole deploy killed with no diagnosis. This version
// binds $PORT immediately via infra/demo-bootstrap-gateway.mjs, which reports
// 503 with live phase/timing detail for every request until the real backend
// is genuinely ready, then hands the port off to the real, unmodified
// infra/public-demo-server.mjs.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import http from 'node:http';
import path from 'node:path';
import { startBootstrapGateway } from './demo-bootstrap-gateway.mjs';
import { demoPublicScheme } from './demo/public-origin.mjs';
import { validateDemoSeedComplete, validateDemoReplayPair } from './demo/seed-contract.mjs';

const root = process.cwd();
const externalPort = String(process.env.PORT || '').trim();
const authority = String(process.env.VIGIA_OPERATOR_PUBLIC_AUTHORITY || '').trim();
const publicScheme = demoPublicScheme(process.env);
const demoHost = publicScheme === 'http' ? '127.0.0.1' : '0.0.0.0';
const apiPort = process.env.VIGIA_EUROPE === '1' ? '14178' : '4178';
const databaseUrl = String(process.env.VIGIA_DATABASE_URL || '').trim();
if (!externalPort) throw new Error('Render PORT is required');
if (!authority) throw new Error('VIGIA_OPERATOR_PUBLIC_AUTHORITY is required');
if (!databaseUrl) throw new Error('VIGIA_DATABASE_URL is required for the demo deployment');
if (process.env.VIGIA_DEMO_CONFIRM !== 'SYNTHETIC_DEMO_ONLY') throw new Error('VIGIA_DEMO_CONFIRM=SYNTHETIC_DEMO_ONLY is required to start the isolated demo service');
for (const marker of ['vigia-public-demo-db', 'vigia-live']) {
  if (databaseUrl.toLowerCase().includes(marker)) throw new Error(`Refusing to start: VIGIA_DATABASE_URL contains "${marker}", a known production identifier.`);
}

const proxyKey = String(process.env.VIGIA_OPERATOR_PROXY_KEY || '').trim() || randomBytes(48).toString('base64url');
const buildIdentity = JSON.parse(await readFile(path.join(root, 'apps/operator-console/dist/build-manifest.json'), 'utf8'));

const gateway = startBootstrapGateway({ host: demoHost, port: Number(externalPort) });
await gateway.listen();
console.log(JSON.stringify({ level: 'info', component: 'render_demo_start', event: 'bootstrap_gateway_listening', port: externalPort }));

function fatal(step, error) {
  gateway.fail(error);
  console.error(JSON.stringify({ level: 'error', component: 'render_demo_start', event: `${step}_failed`, error: String(error?.message ?? error) }));
  process.exitCode = 1;
  // Give Render's log pipeline a moment to flush before the process (and the
  // bootstrap gateway's port) goes away; Render's restart policy takes over
  // from here, and the seed script's own resumability makes the next attempt
  // safe regardless of exactly how far this one got.
  setTimeout(() => process.exit(1), 250);
}

// Runs a child process with stdout piped line-by-line back through our own
// logger (so every line still reaches Render's log stream exactly as before)
// while also updating the bootstrap gateway's live phase from structured
// {"step":...} / {"phase":...} JSON lines the child emits. stderr is
// inherited directly so nothing is ever silently swallowed.
function run(command, args, { env = process.env, onLine = () => {} } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
    createInterface({ input: child.stdout }).on('line', (line) => {
      console.log(line);
      try { onLine(JSON.parse(line)); } catch { /* not every line is JSON; that's fine */ }
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => code === 0 ? resolve() : reject(new Error(`${command} ${args.join(' ')} failed: ${signal || code}`)));
  });
}

function requestJson(pathname, { timeoutMs = 3_000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:${apiPort}${pathname}`, { timeout: timeoutMs }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(Buffer.from(chunk)));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let body = null;
        try { body = text ? JSON.parse(text) : null; } catch {}
        resolve({ status: res.statusCode || 0, body });
      });
    });
    req.once('timeout', () => req.destroy(new Error('request_timeout')));
    req.once('error', reject);
  });
}

async function waitForBackend({ timeoutMs = 150_000 } = {}) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeoutMs) {
    try {
      const release = await requestJson('/api/v10/release');
      last = release;
      gateway.setPhase('waiting_for_api_ready', { apiHttpStatus: release.status, apiStartupPhase: release.body?.process?.startup?.phase ?? null });
      if (release.status === 200 && release.body?.releaseId) {
        const sameIdentity = release.body.releaseId === buildIdentity.releaseId
          && release.body.codeStateHash === buildIdentity.codeStateHash
          && release.body.operationalDataHash === buildIdentity.operationalDataHash
          && release.body.releaseStatementHash === buildIdentity.releaseStatementHash;
        if (!sameIdentity) throw new Error('api_console_release_identity_mismatch');
        if (release.body?.process?.startup?.state === 'failed') throw new Error('api_services_startup_failed');
        if (release.body?.process?.servicesReady === true) return release.body;
      }
    } catch (error) {
      if (['api_console_release_identity_mismatch', 'api_services_startup_failed'].includes(error?.message)) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 1_000));
  }
  throw new Error(`VIGIA demo backend did not become service-ready within ${timeoutMs}ms; lastStatus=${last?.status ?? 'unreachable'}`);
}

const sharedEnv = {
  ...process.env,
  NODE_ENV: 'production',
  VIGIA_UNIVERSE: 'production', // required literal accepted by loadConfig(); the demo/production distinction is the separate database, not this flag
  VIGIA_RUNTIME_PROFILE: 'production',
  VIGIA_LOCAL_SECRETS_DISABLED: '1',
  VIGIA_DATABASE_URL: databaseUrl
};

try {
  gateway.setPhase('migrating_postgis');
  console.log(JSON.stringify({ level: 'info', component: 'render_demo_start', event: 'migrating_demo_postgis', releaseId: buildIdentity.releaseId, databaseMode: 'isolated_demo_postgis' }));
  await run(process.execPath, ['scripts/migrate_postgis.mjs'], { env: sharedEnv });
} catch (error) { fatal('migrate', error); throw error; }

const seedEnv = { ...sharedEnv, VIGIA_DEMO_CONFIRM: 'SYNTHETIC_DEMO_ONLY' };
async function runSeedPass({ phaseName, requireIdempotentReplay = false } = {}) {
  let imported = null;
  let seeded = null;
  gateway.setPhase(phaseName);
  await run(process.execPath, ['scripts/seed_demo_portfolio_scenario.mjs'], {
    env: seedEnv,
    onLine: (event) => {
      if (event?.step) gateway.setPhase(`seed:${event.step}`, { phaseName: event.phase ?? event.subPhase ?? null });
      if (event?.step === 'incident_command_imported') imported = event;
      if (event?.step === 'demo_scenario_seeded') seeded = event;
    }
  });
  // The seed process exposes two independently truthful completion receipts:
  // the governed incident-command import result and the final scenario marker.
  // Compose them only after the child exits cleanly, then validate the exact
  // same strict contract as before. Nothing is inferred or defaulted.
  const completed = imported && seeded ? {
    ...seeded,
    importStatus: imported.importStatus,
    acceptedRecords: imported.acceptedRecords,
    idempotentReplay: imported.idempotentReplay,
    step: 'seed_complete'
  } : null;
  validateDemoSeedComplete(completed, { requireIdempotentReplay });
  return completed;
}

try {
  console.log(JSON.stringify({ level: 'info', component: 'render_demo_start', event: 'seeding_demo_scenario' }));
  const initialSeed = await runSeedPass({ phaseName: 'seeding_demo_scenario' });
  if (process.env.VIGIA_DEMO_DATABASE_MODE === 'ephemeral_local_postgis') {
    const replaySeed = await runSeedPass({ phaseName: 'verifying_demo_seed_replay', requireIdempotentReplay: true });
    const verified = validateDemoReplayPair(initialSeed, replaySeed);
    console.log(JSON.stringify({ level:'info', component:'render_demo_start', event:'demo_seed_contract_verified', ...verified }));
  } else {
    console.log(JSON.stringify({ level:'info', component:'render_demo_start', event:'demo_seed_contract_verified', ...initialSeed, replayVerification:'not_required_for_legacy_external_demo_mode' }));
  }
} catch (error) { fatal('seed', error); throw error; }

const apiEnv = {
  ...sharedEnv,
  HOST: '127.0.0.1',
  PORT: apiPort,
  OPEN_BROWSER: '0',
  VIGIA_OPERATOR_PROXY_KEY: proxyKey,
  VIGIA_OPERATOR_ACTOR_ID: 'portfolio-demo-observer',
  VIGIA_OPERATOR_NAME: 'Portfolio demo observer',
  VIGIA_OPERATOR_TITLE: 'Read-only VIGIA isolated demo',
  VIGIA_OPERATOR_ROLE: 'supervisor',
  // assertLocalVisualizationRequest() (route-security-policy.mjs) requires the
  // request's Origin to equal this exactly. infra/public-demo-server.mjs always
  // sends its validated public origin as Origin on proxied
  // requests — without this, the backend's default ('http://127.0.0.1:4190')
  // never matches, and every basemap/imagery tile request 403s permanently.
  VIGIA_OPERATOR_CONSOLE_ORIGIN: `${publicScheme}://${authority}`
};

gateway.setPhase('starting_api');
console.log(JSON.stringify({ level: 'info', component: 'render_demo_start', event: 'starting_api', releaseId: buildIdentity.releaseId, databaseMode: 'isolated_demo_postgis' }));
const api = spawn(process.execPath, ['apps/api/src/server.mjs'], { cwd: root, env: apiEnv, stdio: 'inherit' });
api.once('error', error => fatal('api_process', error));

let release;
try {
  release = await waitForBackend();
} catch (error) { fatal('api_ready_wait', error); throw error; }
console.log(JSON.stringify({ level: 'info', component: 'render_demo_start', event: 'api_services_ready', releaseId: release.releaseId }));

// Hand the external port off from the bootstrap gateway to the real,
// unmodified public gateway. There is a brief (sub-second) gap between
// closing one HTTP server and opening the next on the same port; that is an
// ordinary bind handoff, not a regression from the old always-late binding
// (the port has already been open and answering 503 for the entire bootstrap
// up to this point).
gateway.setPhase('handing_off_to_public_gateway');
await gateway.stop();

const webEnv = {
  ...sharedEnv,
  HOST: demoHost,
  PORT: externalPort,
  VIGIA_BACKEND_URL: `http://127.0.0.1:${apiPort}`,
  VIGIA_OPERATOR_PROXY_KEY: proxyKey,
  VIGIA_OPERATOR_PUBLIC_AUTHORITY: authority,
  VIGIA_OPERATOR_PUBLIC_SCHEME: publicScheme,
  VIGIA_OPERATOR_PACKAGE_ROOT: path.join(root, 'apps/operator-console'),
  VIGIA_OPERATOR_STATIC_ROOT: 'dist'
};

const web = spawn(process.execPath, ['infra/public-demo-server.mjs'], { cwd: root, env: webEnv, stdio: 'inherit' });
web.once('error', error => { console.error('[vigia-demo] gateway process error', error); process.exit(1); });

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  web.kill('SIGTERM'); api.kill('SIGTERM');
  setTimeout(() => process.exit(code), 3_500).unref();
}
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => shutdown(0));
api.once('exit', (code, signal) => { if (!shuttingDown) { console.error(`[vigia-demo] API exited unexpectedly: ${signal || code}`); shutdown(code || 1); } });
web.once('exit', (code, signal) => { if (!shuttingDown) { console.error(`[vigia-demo] gateway exited unexpectedly: ${signal || code}`); shutdown(code || 1); } });
