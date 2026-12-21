#!/usr/bin/env node
// `npx github:ritamgit-alt/clawback` runs the whole Clawback flow on the fictional demo inbox:
// no OpenClaw, no model, no API key. It always uses a fresh temporary ledger, so it never
// touches real data, and deletes it afterwards.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = mkdtempSync(path.join(tmpdir(), 'clawback-try-'));
const env = { ...process.env, CLAWBACK_HOME: home };
delete env.CLAWBACK_TODAY;
const r = spawnSync('bash', [path.join(root, 'demo', 'cli-walkthrough.sh')], { stdio: 'inherit', env });
const dash = path.join(home, 'dashboard.html');
const kept = path.join(tmpdir(), 'clawback-demo-dashboard.html');
if (existsSync(dash)) copyFileSync(dash, kept);
rmSync(home, { recursive: true, force: true });
if (r.error) {
  console.error(`Couldn't run the demo (${r.error.message}). It needs bash: macOS, Linux or WSL.`);
  process.exit(1);
}
if (existsSync(kept)) console.log(`\nDashboard, kept for you: ${kept}`);
console.log('That was the fictional inbox, run with no model. Set it up for real: https://github.com/ritamgit-alt/clawback#install');
process.exit(r.status ?? 1);
