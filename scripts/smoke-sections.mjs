// Smoke test: does the client build correct URLs and parse data for EVERY section?
// Runs the real code path (loadEnv -> WowheadClient) against live Wowhead.
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

const dist = (p) => pathToFileURL(join(process.cwd(), 'dist', p)).href;
const { loadEnv, sectionPrefix, isKnownSection, SECTIONS } = await import(dist('config.js'));
const { WowheadClient } = await import(dist('wowhead/client.js'));
const { specForPath, primaryListview } = await import(dist('wowhead/listing.js'));

const sections = Object.keys(SECTIONS);
let bad = 0;

for (const env of sections) {
  process.env.WOWHEAD_ENV = env;
  const e = loadEnv();
  const label = (env || '(retail)').padEnd(12);
  if (!isKnownSection(e)) {
    console.log(`${label} UNKNOWN SECTION`);
    bad++;
    continue;
  }
  const client = new WowheadClient(e);
  const spec = specForPath('items');
  try {
    // 1. URL shape: the path after the host must not contain "//" (an empty
    //    WOWHEAD_ENV interpolated naively yields https://www.wowhead.com//items).
    const pageUrl = client.pageUrl('item', 39);
    const listingUrl = client.listingUrl('items', ['quality:0']);
    const pathOf = (u) => new URL(u).pathname;
    const shapeOk =
      !pathOf(pageUrl).includes('//') &&
      !pathOf(listingUrl).includes('//') &&
      pathOf(pageUrl) === `/${env ? env + '/' : ''}item=39`;
    // 2. A real listing fetch: the partition tree's first step.
    const listing = await client.listing('items');
    const lv = primaryListview(listing, spec);
    const rows = lv?.rows.length ?? 0;
    // 3. Names table (tooltip service) for this section.
    const globals = await client.globalNames();
    const areas = globals?.areas?.size ?? 0;
    console.log(
      `${label} prefix="${sectionPrefix(e)}" shape=${shapeOk ? 'ok' : 'BAD'} ` +
        `pageUrl=${pageUrl.replace('https://www.wowhead.com', '')} ` +
        `listingUrl=${pathOf(listingUrl)} ` +
        `totalFound=${lv?.totalFound ?? '?'} rows=${rows} areas=${areas}`,
    );
    if (!shapeOk || rows === 0 || areas === 0) bad++;
  } catch (err) {
    console.log(`${label} FAILED: ${err.message}`);
    bad++;
  }
  await new Promise((r) => setTimeout(r, 700));
}

console.log(bad === 0 ? '\nAll sections OK.' : `\n${bad} problem(s).`);
process.exit(bad === 0 ? 0 : 1);
