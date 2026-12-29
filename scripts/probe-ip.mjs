#!/usr/bin/env node
/**
 * Can this machine reach Wowhead at all?
 *
 * Fetches a handful of real item pages per site section and reports what
 * Wowhead answered: the HTTP status, the page size, and whether the source
 * tables (drop chances, vendors) actually parsed. Run on GitHub's runners this
 * answers "does Wowhead accept a datacenter IP?" in about a minute, which is
 * what decides whether the Cloudflare relay is needed.
 *
 * Usage: node scripts/probe-ip.mjs [pagesPerSection]
 */
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const perSection = Math.max(1, Number(process.argv[2] ?? 4));
const dist = (p) => pathToFileURL(join(process.cwd(), 'dist', p)).href;
const { loadEnv, SECTIONS } = await import(dist('config.js'));
const { WowheadClient } = await import(dist('wowhead/client.js'));
const { parseItemPage } = await import(dist('wowhead/pages.js'));

const log = console.error;
log(`Probing from this host, ${perSection} item page(s) per section.`);

let failures = 0;
for (const env of Object.keys(SECTIONS)) {
  process.env.WOWHEAD_ENV = env;
  const e = loadEnv();
  const client = new WowheadClient(e);
  const label = (env || 'retail').padEnd(12);

  // Ids that exist in every section: low-numbered classic-era items.
  const ids = [39, 44, 46, 69, 2508, 3576].slice(0, perSection);
  const results = [];
  for (const id of ids) {
    const t0 = Date.now();
    try {
      const html = await client.fetchText(client.pageUrl('item', id));
      const info = parseItemPage(html, id);
      const sources = info?.sources ?? {};
      const tables = Object.keys(sources).filter((k) => (sources[k] ?? []).length > 0);
      results.push({ id, ms: Date.now() - t0, ok: Boolean(info), bytes: html.length, tables });
    } catch (err) {
      results.push({ id, ms: Date.now() - t0, ok: false, error: err.message.slice(0, 90) });
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  const okCount = results.filter((r) => r.ok).length;
  log(
    `${label} ${okCount}/${results.length} parsed` +
      (okCount === 0 ? '  <-- BLOCKED or unparsable' : ''),
  );
  for (const r of results) {
    log(
      `   item ${String(r.id).padEnd(6)} ${r.ok ? 'ok  ' : 'FAIL'} ${String(r.ms).padStart(6)}ms` +
        (r.error ? ` ${r.error}` : r.tables.length ? ` tables: ${r.tables.join(',')}` : ' (no source tables)'),
    );
  }
  if (okCount === 0) failures++;
}

log(failures === 0 ? '\nEvery section answered.' : `\n${failures} section(s) did not answer.`);
process.exit(failures === 0 ? 0 : 1);
