#!/usr/bin/env node
// Demo-only stand-in for the Clawback CLI: runs the real one unchanged and appends what ran and what
// it printed to $CLAWBACK_TRACE, so demo/telegram-demo.sh can show it live. Point CLAWBACK_CLI here
// and CLAWBACK_REAL_CLI at skills/clawback/scripts/clawback.mjs.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const args = process.argv.slice(2);
const t0 = Date.now();
const r = spawnSync(process.execPath, [process.env.CLAWBACK_REAL_CLI, ...args], {
  stdio: ['inherit', 'pipe', 'pipe'],
  env: process.env,
  maxBuffer: 64 * 1024 * 1024,
});
process.stdout.write(r.stdout ?? '');
process.stderr.write(r.stderr ?? '');
if (process.env.CLAWBACK_TRACE) {
  try {
    fs.appendFileSync(process.env.CLAWBACK_TRACE, JSON.stringify({
      t: t0, ms: Date.now() - t0, args, code: r.status, out: String(r.stdout ?? ''), err: String(r.stderr ?? ''),
    }) + '\n');
  } catch {}
}
process.exit(r.status ?? 1);
