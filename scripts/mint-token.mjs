// Mint (or reuse) the aws-waf-token before any crawling starts.
//
// The first real scrape lost 453 of its 587 item failures to "no WAF token
// (mint failed)": the mint was triggered from inside the crawl, on a runner
// that was already running twelve concurrent fetches, and Chrome could not
// come up in time. Minting here, while the runner is idle, means the crawl
// starts holding a token and never has to mint one under load. A token is
// good for ~72h and a crawl is hours, so one mint per run is enough.
//
// Exits 0 when a usable token is in place, 1 when it is not, so the workflow
// fails in seconds instead of after four hours of crawling without one.

import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = (p) => pathToFileURL(join(root, 'dist', p));

const { loadEnv, sectionPrefix } = await import(dist('config.js'));
const { WafTokenStore } = await import(dist('wowhead/token.js'));

const env = loadEnv();
const base = `${env.WOWHEAD_BASE_URL}/${sectionPrefix(env)}`;
const file = env.WOWHEAD_TOKEN_FILE || join(homedir(), '.wowhead-token');

const tokens = new WafTokenStore(
  file,
  env.WOWHEAD_CHROME_PATH || undefined,
  env.WOWHEAD_TOKEN_MAX_AGE_HOURS,
  {
    mintUrl: env.WOWHEAD_MINT_URL || `${base}items`,
    deadlineMs: env.MINT_DEADLINE_MS,
    cookieWaitMs: env.MINT_COOKIE_WAIT_MS,
    callTimeoutMs: Math.max(5_000, Math.min(20_000, env.MINT_DEADLINE_MS - 5_000)),
  },
  env.MINT_FAILURE_BACKOFF_MS,
);

const attempts = Math.max(1, Number(process.env.MINT_ATTEMPTS || 5));
const backoffMs = Math.max(1_000, Number(process.env.MINT_RETRY_BACKOFF_MS || 20_000));

for (let attempt = 1; attempt <= attempts; attempt++) {
  const existing = tokens.get();
  if (existing) {
    console.log(`aws-waf-token already on disk (${existing.length} chars); not minting again`);
    process.exit(0);
  }
  console.log(`minting an aws-waf-token, attempt ${attempt}/${attempts} ...`);
  const token = await tokens.getOrMint(true);
  if (token) {
    console.log(`minted an aws-waf-token (${token.length} chars) -> ${file}`);
    process.exit(0);
  }
  if (attempt < attempts) await new Promise((r) => setTimeout(r, backoffMs * attempt));
}

console.error('::error::no aws-waf-token after ' + attempts + ' attempts; crawling would fail most pages');
process.exit(1);
