#!/usr/bin/env node
/**
 * Where the scrape actually is, without waiting for the job to finish.
 *
 * GitHub serves the log of a *running* job only over a websocket, so
 * `gh run --log` and the jobs/<id>/logs endpoint both come back empty while a
 * crawl is in flight. What *is* available live is (a) the step list with its
 * timestamps and (b) workflow annotations — every `::error::` and
 * `::warning::` a step emits shows up there the moment it is emitted.
 *
 * So: step list says how far each section got, annotations say whether anything
 * complained. That is the whole check, and it runs in about two seconds.
 *
 * Usage:  node scripts/status.mjs [run-id]
 */
import { execFileSync } from 'node:child_process';

const gh = (args) => {
  try {
    return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 });
  } catch (err) {
    return `@@ERR@@ ${err.message.split('\n')[0]}`;
  }
};
const ghJson = (args) => {
  const out = gh(args);
  if (out.startsWith('@@ERR@@')) return null;
  try {
    return JSON.parse(out);
  } catch {
    return null;
  }
};

const REPO = 'familiekairies-cmd/wowhead-db';
const dur = (fromIso, toIso = new Date()) => {
  const ms = toIso - new Date(fromIso);
  if (!Number.isFinite(ms) || ms < 0) return '?';
  const m = Math.round(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m` : `${m}m`;
};

// --jq prints raw lines, not JSON, so this one must not go through ghJson.
const latestScrapeId = () => gh(['api', `repos/${REPO}/actions/runs?per_page=30`, '--jq',
  '.workflow_runs[]|select(.name=="scrape")|.id']).trim().split('\n')[0].trim();

const runId = (process.argv[2] || latestScrapeId() || '').trim();
if (!runId) {
  console.error('no scrape run found');
  process.exit(1);
}

const run = ghJson(['api', `repos/${REPO}/actions/runs/${runId}`]);
if (!run) {
  console.error(`could not read run ${runId}`);
  process.exit(1);
}

console.log(`run ${runId}  ${run.status}/${run.conclusion ?? '-'}  started ${run.run_started_at} (${dur(run.run_started_at)} ago)`);
console.log(`sha ${run.head_sha.slice(0, 7)}  attempt ${run.run_attempt}`);

const jobs = ghJson(['api', `repos/${REPO}/actions/runs/${runId}/jobs?per_page=20`])?.jobs ?? [];
if (jobs.length === 0) {
  console.error('no jobs');
  process.exit(1);
}

const checkRuns = ghJson(['api', `repos/${REPO}/commits/${run.head_sha}/check-runs?per_page=20`])?.check_runs ?? [];
const byName = new Map(checkRuns.map((c) => [c.name, c.id]));

let trouble = 0;
for (const job of jobs) {
  // Caller jobs are named "<section> / <section>"; show the section once.
  const name = (job.name.split(' / ')[0] || job.name).trim();
  const running = job.steps.find((s) => s.status === 'in_progress');
  const lastOk = [...job.steps].reverse().find((s) => s.status === 'completed' && s.conclusion === 'success');
  const lastBad = job.steps.find((s) => s.status === 'completed' && s.conclusion !== 'success');

  const id = byName.get(job.name);
  const anns = id ? ghJson(['api', `repos/${REPO}/check-runs/${id}/annotations`]) ?? [] : [];
  // A cancelled run annotates everything it touches; that is not a crawl fault.
  const real = anns.filter((a) => !/canceled/i.test(a.message ?? ''));
  if (real.length > 0) trouble += real.length;

  const bits = [];
  if (running) bits.push(`läuft: ${running.name} seit ${dur(running.started_at)}`);
  else if (lastBad) bits.push(`Halt bei "${lastBad.name}": ${lastBad.conclusion}`);
  else if (lastOk) bits.push(`zuletzt ok: ${lastOk.name}`);
  bits.push(`${real.length} Meldung${real.length === 1 ? '' : 'en'}`);

  const flag = job.conclusion === 'failure' ? '!!' : job.status === 'in_progress' ? '..' : '--';
  console.log(`  ${flag} ${name.padEnd(14)} ${job.status}/${job.conclusion ?? '-'}  ${bits.join('  |  ')}`);

  for (const a of real.slice(0, 4)) {
    console.log(`       [${a.annotation_level}] ${String(a.message ?? '').replace(/\s+/g, ' ').slice(0, 160)}`);
  }
}

console.log(trouble === 0
  ? '\nkeine Fehler- oder Warnmeldungen'
  : `\n${trouble} Meldung(en) — Details oben`);