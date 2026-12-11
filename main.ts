// Token Launch Radar — program entry (Node 22+, standard library only).
//
// Reads the sealed DefiLlama snapshot (/input/snapshot.json, or --input
// <file|dir> for a local run), prices every protocol that records no token
// against live-token comps (lib/model.ts), and writes:
//   /output/board.json    ranked rows for the gate
//   /output/data.js       the same board + comps, for the static dashboard
//   /output/dashboard/    copied from this repo
//   /output/screenshots/  copied from this repo
//   /output/dossier.json  via the vendored make.fun library, written last
// Local run:  MAKEFUN_OUTPUT_DIR=out node main.ts --input ../kit/input/snapshot.json
// Output is deterministic: same snapshot in, byte-identical files out.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repo = fileURLToPath(new URL('.', import.meta.url));

function flag(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : fallback;
}

const inputArg = flag('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token-radar: snapshot not found at ${inputFile} (pass --input <snapshot.json|dir>)\n`);
  process.exit(2);
}
const outDir = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue) {
  process.stderr.write(`token-radar: board fails its own gate check: ${issue}\n`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(radar));

function copyDir(name: string): string[] {
  const from = join(repo, name);
  const to = join(outDir, name);
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from).filter((n) => !n.startsWith('.') && statSync(join(from, n)).isFile()).sort();
  for (const n of names) copyFileSync(join(from, n), join(to, n));
  return names;
}

const dash = copyDir('dashboard');
const shots = copyDir('screenshots');
if (shots.length < 3 || shots.length > 4) {
  process.stderr.write(`token-radar: screenshots/ holds ${shots.length} images, the gate wants 3-4\n`);
  process.exit(1);
}

writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, {
    text_max_bytes: 65_536,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

process.stdout.write(
  `token-radar: scanned ${radar.scanned} protocols, ${radar.live_size} live-token comps, ` +
  `${board.length} pre-token rows (${radar.watchlist_size} watchlist + ${radar.early_size} early)\n` +
  `token-radar: wrote board.json, data.js, dashboard/ (${dash.length} files), ` +
  `screenshots/ (${shots.length} images), dossier.json to ${outDir}\n`,
);
