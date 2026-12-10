#!/usr/bin/env node
// Machine-wide (multi-slot, default 1) and per-project render locks.
//
// By default only 1 render runs on this machine at a time so heavy Chrome/FFmpeg/Python jobs never fight over CPU, GPU
// or RAM, and two runs of the same project never overwrite each other's scratch files under projects/<name>/out/.
// The allowable concurrent render count (1..4, default 1) is persisted in ~/.contentskills/render.config.json and
// respected by both the local server and external CLI scripts.
//
// Machine lock path: ~/.contentskills/render.lock (slot 1; slots 2..N use render.slot-N.lock).
// Override with CONTENTSKILLS_RENDER_LOCK; set "off" to disable.
// Waiting processes register in ~/.contentskills/render.waiters/ so `--status` shows active renders and waiters.
//
// CLI usage (for brand scripts, ffmpeg jobs, or checking status):
//   node pipeline/lock.mjs --status [--json]
//   node pipeline/lock.mjs --run [--project <name>] [--timeout <minutes>] [--no-wait] -- <command> [args...]
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync} from 'node:fs';
import {homedir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const MACHINE_ENV = 'CONTENTSKILLS_MACHINE_LOCK_HOLDER';
const PROJECT_ENV = 'CONTENTSKILLS_PROJECT_LOCK_HOLDER';
const HALF_WRITTEN_GRACE_MS = 2000;
export const MAX_CONCURRENT_MIN = 1;
export const MAX_CONCURRENT_MAX = 4;

/** Active locks held by this process, keyed by resolved lock file path (for safe in-process re-entrancy). */
const held = new Map();

const alive = pid => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};

const readJson = file => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
};

const formatAge = ms => {
  const secs = Math.max(0, Math.floor(ms / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60), rem = secs % 60;
  if (mins < 60) return rem ? `${mins}m ${rem}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60), remMin = mins % 60;
  return remMin ? `${hrs}h ${remMin}m` : `${hrs}h`;
};

const defaultTimeoutMinutes = () => {
  const fromEnv = Number(process.env.CONTENTSKILLS_LOCK_TIMEOUT_MINUTES);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : 45;
};

const clampConcurrent = n => {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return MAX_CONCURRENT_MIN;
  return Math.max(MAX_CONCURRENT_MIN, Math.min(MAX_CONCURRENT_MAX, v));
};

/** Canonical machine-wide render lock path (slot 1), identical across .pipeline/, repo root, and external scripts. */
export function machineLockPath() {
  const raw = process.env.CONTENTSKILLS_RENDER_LOCK;
  if (raw !== undefined) {
    const trimmed = raw.trim();
    if (!trimmed || /^(off|none|false|0)$/i.test(trimmed)) return null;
    return resolve(trimmed);
  }
  return join(homedir(), '.contentskills', 'render.lock');
}

export function waitersDirFor(lockFile) {
  return join(dirname(lockFile), `${basename(lockFile, '.lock')}.waiters`);
}

export function configPathFor(lockFile) {
  return join(dirname(lockFile), `${basename(lockFile, '.lock')}.config.json`);
}

export function slotLockPath(lockFile, slot) {
  const resolved = resolve(lockFile);
  if (slot <= 1) return resolved;
  return join(dirname(resolved), `${basename(resolved, '.lock')}.slot-${slot}.lock`);
}

/** Allowable concurrent renders on this machine (1..4, default 1). */
export function getMaxConcurrent() {
  const lockFile = machineLockPath();
  if (!lockFile) return MAX_CONCURRENT_MIN;
  const cfg = readJson(configPathFor(lockFile));
  if (cfg && typeof cfg.maxConcurrent === 'number') return clampConcurrent(cfg.maxConcurrent);
  return MAX_CONCURRENT_MIN;
}

/** Persists the allowable concurrent render count (1..4) so both the local server and CLI scripts respect it. */
export function setMaxConcurrent(value) {
  const next = clampConcurrent(value);
  const lockFile = machineLockPath();
  if (!lockFile) return next;
  const cfgFile = configPathFor(lockFile);
  mkdirSync(dirname(cfgFile), {recursive: true});
  const payload = JSON.stringify({maxConcurrent: next, updatedAt: new Date().toISOString()}, null, 2) + '\n';
  const tmp = `${cfgFile}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, payload);
  try {
    renameSync(tmp, cfgFile);
  } catch (err) {
    try { unlinkSync(tmp); } catch {}
    if (err && (err.code === 'EPERM' || err.code === 'EACCES' || err.code === 'EBUSY')) {
      writeFileSync(cfgFile, payload);
    } else {
      throw err;
    }
  }
  return next;
}

function projectLockPath(project) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  return join(root, 'projects', project, 'out', '.make.lock');
}

function parseInheritedMachine() {
  const raw = process.env[MACHINE_ENV];
  if (!raw) return null;
  const parts = raw.split(':');
  // Supports both "<pid>:<token>" (slot 1) and "<slot>:<pid>:<token>".
  if (parts.length === 2) {
    const pid = Number(parts[0]), token = parts[1];
    return Number.isInteger(pid) && token ? {slot: 1, pid, token} : null;
  }
  if (parts.length >= 3) {
    const slot = Number(parts[0]), pid = Number(parts[1]), token = parts.slice(2).join(':');
    return Number.isInteger(slot) && slot >= 1 && Number.isInteger(pid) && token ? {slot, pid, token} : null;
  }
  return null;
}

function parseInheritedProject(expectedProject) {
  const raw = process.env[PROJECT_ENV];
  if (!raw) return null;
  const parts = raw.split(':');
  if (parts.length < 3) return null;
  const token = parts.pop();
  const pid = Number(parts.pop());
  const project = parts.join(':');
  return project === expectedProject && Number.isInteger(pid) && token ? {pid, token} : null;
}

function listWaiters(waitersDir, {prune = true} = {}) {
  if (!waitersDir || !existsSync(waitersDir)) return [];
  const live = [];
  for (const name of readdirSync(waitersDir)) {
    if (!name.endsWith('.json')) continue;
    const file = join(waitersDir, name);
    const entry = readJson(file);
    if (!entry || !alive(entry.pid)) {
      if (prune) {
        try {
          const age = Date.now() - statSync(file).mtimeMs;
          if (entry || age > HALF_WRITTEN_GRACE_MS) unlinkSync(file);
        } catch {}
      }
      continue;
    }
    live.push(entry);
  }
  return live.sort((a, b) => Date.parse(a.queuedAt || 0) - Date.parse(b.queuedAt || 0));
}

function removeStaleLock(file) {
  const stale = `${file}.stale.${process.pid}.${Date.now()}.${randomUUID().slice(0, 8)}`;
  try {
    renameSync(file, stale);
  } catch {
    return false;
  }
  try { unlinkSync(stale); } catch {}
  return true;
}

function scanSlots(lockFile, {cleanStale = false, quiet = true} = {}) {
  const holders = [];
  const stale = [];
  let hasFreshHalfWritten = false;
  for (let slot = 1; slot <= MAX_CONCURRENT_MAX; slot++) {
    const file = slotLockPath(lockFile, slot);
    if (!existsSync(file)) continue;
    const raw = readJson(file);
    if (!raw) {
      let age = HALF_WRITTEN_GRACE_MS + 1;
      try { age = Date.now() - statSync(file).mtimeMs; } catch {}
      if (age < HALF_WRITTEN_GRACE_MS) {
        hasFreshHalfWritten = true;
      } else if (cleanStale) {
        removeStaleLock(file);
      }
      continue;
    }
    if (alive(raw.pid)) {
      holders.push({...raw, slot});
    } else {
      stale.push({...raw, slot});
      if (cleanStale && removeStaleLock(file) && !quiet) {
        console.log(`Taking over a stale render lock${raw.project ? ` from ${raw.project}` : ''} (slot ${slot}, pid ${raw.pid}, no longer running).`);
      }
    }
  }
  return {holders, stale, hasFreshHalfWritten};
}

function makeNoopRelease(slot = 1, holderEnv = '') {
  const fn = () => {};
  fn.slot = slot;
  fn.holderEnv = holderEnv;
  return fn;
}

/**
 * Take one machine-wide render slot (respecting ~/.contentskills/render.config.json maxConcurrent, default 1).
 * When `exclusiveSlot: true` (used by packages/local for multi-slot pooling), always claims a distinct free slot
 * instead of reusing an already-held slot in this same process, and exposes `release.slot` and `release.holderEnv`
 * without mutating global process.env.
 */
export async function lockMachine({
  project = '',
  command = '',
  wait = !process.argv.includes('--no-wait'),
  timeoutMinutes = defaultTimeoutMinutes(),
  pollMs = 1000,
  remindMs = 60_000,
  quiet = false,
  installSignalHandlers = true,
  exclusiveSlot = false,
  onWait = null,
} = {}) {
  const baseLock = machineLockPath();
  if (!baseLock) return makeNoopRelease(1, '');
  const resolvedBase = resolve(baseLock);

  // 1. In-process re-entrancy (for CLI scripts like make.mjs -> combine.mjs; skipped for worker slot pool).
  if (!exclusiveSlot) {
    for (let slot = 1; slot <= MAX_CONCURRENT_MAX; slot++) {
      const slotFile = slotLockPath(resolvedBase, slot);
      const existing = held.get(slotFile);
      if (existing) {
        existing.count += 1;
        let released = false;
        const fn = () => {
          if (released) return;
          released = true;
          existing.count -= 1;
          if (existing.count <= 0) existing.releaseFile();
        };
        fn.slot = slot;
        fn.holderEnv = `${slot}:${process.pid}:${existing.token}`;
        return fn;
      }
    }

    // 2. Child-process re-entrancy: if our parent holds a live machine slot, inherit it as a no-op.
    const inherited = parseInheritedMachine();
    if (inherited) {
      const slotFile = slotLockPath(resolvedBase, inherited.slot);
      const current = readJson(slotFile);
      if (current && current.pid === inherited.pid && current.token === inherited.token && alive(current.pid)) {
        return makeNoopRelease(inherited.slot, process.env[MACHINE_ENV] || '');
      }
    }
  }

  mkdirSync(dirname(resolvedBase), {recursive: true});
  const waitersDir = waitersDirFor(resolvedBase);
  const token = randomUUID();
  const defaultCmd = [basename(process.argv[1] || 'node'), ...process.argv.slice(2)].join(' ');
  const meBase = {
    pid: process.pid,
    token,
    project: project || '',
    command: command || defaultCmd,
    cwd: process.cwd(),
    started: new Date().toISOString(),
  };

  const startedWaitingAt = Date.now();
  const deadline = startedWaitingAt + timeoutMinutes * 60_000;
  let waiterFile = null;
  const clearWaiter = () => {
    if (!waiterFile) return;
    const f = waiterFile;
    waiterFile = null;
    try { unlinkSync(f); } catch {}
  };
  const onWaitExit = () => clearWaiter();
  process.on('exit', onWaitExit);

  let lastHolderKey = null;
  let lastRemindAt = 0;
  let acquiredSlot = 0;
  let acquiredFile = '';

  try {
    for (;;) {
      const maxSlots = getMaxConcurrent();
      const scan = scanSlots(resolvedBase, {cleanStale: true, quiet});

      // Only try to claim a free slot if total live renders across ALL slots is below maxSlots
      // (so dialing concurrency down from 2 -> 1 waits for active renders to drop below 1).
      if (!scan.hasFreshHalfWritten && scan.holders.length < maxSlots) {
        for (let slot = 1; slot <= maxSlots; slot++) {
          const candidate = slotLockPath(resolvedBase, slot);
          try {
            const fd = openSync(candidate, 'wx');
            try { writeSync(fd, Buffer.from(JSON.stringify({...meBase, slot}) + '\n', 'utf8')); } finally { closeSync(fd); }
            acquiredSlot = slot;
            acquiredFile = candidate;
            break;
          } catch (e) {
            if (e.code !== 'EEXIST') throw e;
          }
        }
        if (acquiredSlot > 0) break;
        // Another process grabbed the last slot right beside us; re-evaluate.
        await sleep(100);
        continue;
      }

      if (scan.hasFreshHalfWritten && scan.holders.length === 0) {
        await sleep(200);
        continue;
      }

      const h = scan.holders[0] ?? {pid: 0, token: '', project: 'another render', command: 'render', started: ''};
      const label = h.project || 'another render';
      const extra = scan.holders.length > 1 ? ` (+${scan.holders.length - 1} other)` : '';
      const who = `${label}${extra}, pid ${h.pid} (${h.command || 'render'}, started ${h.started})`;
      if (!wait) throw Error(`Stopped: render lock is held by ${who}. Wait for it to finish, or stop it, then run this again.`);
      if (Date.now() > deadline) throw Error(`Stopped after waiting ${timeoutMinutes} min: render lock is still held by ${who}.`);

      if (!waiterFile) {
        try {
          mkdirSync(waitersDir, {recursive: true});
          const wf = join(waitersDir, `${Date.now()}-${process.pid}-${token.slice(0, 8)}.json`);
          writeFileSync(wf, JSON.stringify({
            pid: process.pid,
            token,
            project: meBase.project,
            command: meBase.command,
            cwd: meBase.cwd,
            queuedAt: new Date().toISOString(),
          }) + '\n');
          waiterFile = wf;
        } catch {}
      }

      const holderKey = scan.holders.map(x => `${x.slot}:${x.pid}:${x.token ?? ''}`).join('|');
      const now = Date.now();
      const elapsed = now - startedWaitingAt;
      if (holderKey !== lastHolderKey) {
        lastHolderKey = holderKey;
        lastRemindAt = now;
        if (!quiet) console.log(`Waiting for ${label}${extra}, pid ${h.pid} (${h.command || 'render'}, started ${h.started}). (--no-wait stops instead.)`);
        onWait?.(h, elapsed);
      } else if (now - lastRemindAt >= remindMs) {
        lastRemindAt = now;
        if (!quiet) console.log(`Still waiting for ${label}${extra}, pid ${h.pid} (${formatAge(elapsed)} elapsed).`);
        onWait?.(h, elapsed);
      }

      await sleep(pollMs);
    }
  } finally {
    clearWaiter();
    process.removeListener('exit', onWaitExit);
  }

  const holderEnv = `${acquiredSlot}:${process.pid}:${token}`;
  const prevEnv = !exclusiveSlot ? process.env[MACHINE_ENV] : undefined;
  if (!exclusiveSlot) process.env[MACHINE_ENV] = holderEnv;

  let released = false;
  const sigHandlers = [];
  const onExit = () => releaseFile();

  function releaseFile() {
    if (released) return;
    released = true;
    held.delete(acquiredFile);
    process.removeListener('exit', onExit);
    for (const [sig, fn] of sigHandlers) process.removeListener(sig, fn);
    if (!exclusiveSlot) {
      if (prevEnv === undefined) delete process.env[MACHINE_ENV];
      else process.env[MACHINE_ENV] = prevEnv;
    }
    const current = readJson(acquiredFile);
    if (current?.token === token || (!current?.token && current?.pid === process.pid)) {
      try { unlinkSync(acquiredFile); } catch {}
    }
  }

  const entry = {count: 1, token, releaseFile};
  held.set(acquiredFile, entry);
  process.on('exit', onExit);

  if (installSignalHandlers) {
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
      const fn = () => { releaseFile(); process.exit(130); };
      sigHandlers.push([sig, fn]);
      process.once(sig, fn);
    }
  }

  let callerReleased = false;
  const releaseFn = () => {
    if (callerReleased) return;
    callerReleased = true;
    entry.count -= 1;
    if (entry.count <= 0) releaseFile();
  };
  releaseFn.slot = acquiredSlot;
  releaseFn.holderEnv = holderEnv;
  return releaseFn;
}

/** Take the per-project render lock (projects/<name>/out/.make.lock), waiting if another run holds it. */
export async function lockProject(project, {
  command = '',
  wait = !process.argv.includes('--no-wait'),
  timeoutMinutes = defaultTimeoutMinutes(),
  pollMs = 1000,
  remindMs = 60_000,
  quiet = false,
  installSignalHandlers = true,
  onWait = null,
} = {}) {
  if (!project) return () => {};
  const resolved = resolve(projectLockPath(project));

  const existing = held.get(resolved);
  if (existing) {
    existing.count += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      existing.count -= 1;
      if (existing.count <= 0) existing.releaseFile();
    };
  }

  const inherited = parseInheritedProject(project);
  if (inherited) {
    const current = readJson(resolved);
    if (current && current.pid === inherited.pid && current.token === inherited.token && alive(current.pid)) {
      return () => {};
    }
  }

  mkdirSync(dirname(resolved), {recursive: true});
  const token = randomUUID();
  const defaultCmd = [basename(process.argv[1] || 'node'), ...process.argv.slice(2)].join(' ');
  const me = {
    pid: process.pid,
    token,
    project,
    command: command || defaultCmd,
    cwd: process.cwd(),
    started: new Date().toISOString(),
  };

  const startedWaitingAt = Date.now();
  const deadline = startedWaitingAt + timeoutMinutes * 60_000;
  let lastHolderKey = null;
  let lastRemindAt = 0;

  for (;;) {
    try {
      const fd = openSync(resolved, 'wx');
      try { writeSync(fd, Buffer.from(JSON.stringify(me) + '\n', 'utf8')); } finally { closeSync(fd); }
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }

    const h = readJson(resolved);
    if (!h) {
      let age = HALF_WRITTEN_GRACE_MS + 1;
      try { age = Date.now() - statSync(resolved).mtimeMs; } catch {}
      if (age < HALF_WRITTEN_GRACE_MS) { await sleep(200); continue; }
      removeStaleLock(resolved);
      continue;
    }

    if (!alive(h.pid)) {
      if (removeStaleLock(resolved) && !quiet) {
        console.log(`Taking over a stale render lock on ${project} (pid ${h.pid}, no longer running).`);
      }
      continue;
    }

    const who = `${project}, pid ${h.pid} (${h.command || 'make'}, started ${h.started})`;
    if (!wait) throw Error(`Stopped: another render of ${who} is running. Wait for it to finish, or stop it, then run this again.`);
    if (Date.now() > deadline) throw Error(`Stopped after waiting ${timeoutMinutes} min: another render of ${who} is still running.`);

    const holderKey = `${h.pid}:${h.token ?? ''}`;
    const now = Date.now();
    const elapsed = now - startedWaitingAt;
    if (holderKey !== lastHolderKey) {
      lastHolderKey = holderKey;
      lastRemindAt = now;
      if (!quiet) console.log(`Waiting for ${who}. (--no-wait stops instead.)`);
      onWait?.(h, elapsed);
    } else if (now - lastRemindAt >= remindMs) {
      lastRemindAt = now;
      if (!quiet) console.log(`Still waiting for ${project}, pid ${h.pid} (${formatAge(elapsed)} elapsed).`);
      onWait?.(h, elapsed);
    }
    await sleep(pollMs);
  }

  const prevEnv = process.env[PROJECT_ENV];
  process.env[PROJECT_ENV] = `${project}:${process.pid}:${token}`;

  let released = false;
  const sigHandlers = [];
  const onExit = () => releaseFile();

  function releaseFile() {
    if (released) return;
    released = true;
    held.delete(resolved);
    process.removeListener('exit', onExit);
    for (const [sig, fn] of sigHandlers) process.removeListener(sig, fn);
    if (prevEnv === undefined) delete process.env[PROJECT_ENV];
    else process.env[PROJECT_ENV] = prevEnv;
    const current = readJson(resolved);
    if (current?.token === token || (!current?.token && current?.pid === process.pid)) {
      try { unlinkSync(resolved); } catch {}
    }
  }

  const entry = {count: 1, token, releaseFile};
  held.set(resolved, entry);
  process.on('exit', onExit);

  if (installSignalHandlers) {
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
      const fn = () => { releaseFile(); process.exit(130); };
      sigHandlers.push([sig, fn]);
      process.once(sig, fn);
    }
  }

  let callerReleased = false;
  return () => {
    if (callerReleased) return;
    callerReleased = true;
    entry.count -= 1;
    if (entry.count <= 0) releaseFile();
  };
}

/** Snapshot of the machine-wide render lock slots and live queued waiters. */
export function lockStatus() {
  const lockFile = machineLockPath();
  if (!lockFile) {
    return {busy: false, full: false, disabled: true, maxConcurrent: MAX_CONCURRENT_MIN, activeCount: 0, lockFile: null, holder: null, holders: [], stale: [], waiters: []};
  }
  const maxConcurrent = getMaxConcurrent();
  const {holders, stale} = scanSlots(lockFile, {cleanStale: false});
  const waiters = listWaiters(waitersDirFor(lockFile), {prune: true});
  return {
    busy: holders.length > 0,
    full: holders.length >= maxConcurrent,
    disabled: false,
    maxConcurrent,
    activeCount: holders.length,
    lockFile,
    holder: holders[0] ?? null,
    holders,
    stale,
    waiters,
  };
}

/** Plain-text summary of who holds the machine lock slot(s) and what is waiting. */
export function formatLockStatus(status = lockStatus()) {
  if (status.disabled) return 'Render lock: DISABLED (CONTENTSKILLS_RENDER_LOCK=off)';
  const lines = [];
  const multi = status.maxConcurrent > 1;
  const slotSummary = multi ? ` (${status.activeCount}/${status.maxConcurrent} slots)` : '';
  if (status.holders.length > 0) {
    lines.push(`Render lock: ${status.full ? 'BUSY' : 'ACTIVE'}${slotSummary}`);
    if (status.holders.length === 1 && !multi) {
      const h = status.holders[0];
      const age = h.started ? ` (${formatAge(Date.now() - Date.parse(h.started))} ago)` : '';
      lines.push(`  Holding:  ${h.project || '(unnamed)'} (pid ${h.pid})`);
      lines.push(`  Command:  ${h.command || '(unknown)'}`);
      lines.push(`  Started:  ${h.started || '(unknown)'}${age}`);
    } else {
      for (const h of status.holders) {
        const age = h.started ? ` (${formatAge(Date.now() - Date.parse(h.started))} ago)` : '';
        lines.push(`  Slot ${h.slot}:   ${h.project || '(unnamed)'} (pid ${h.pid}) — ${h.command || '(unknown)'}${age}`);
      }
    }
    lines.push(`  Lock:     ${status.lockFile}`);
  } else {
    lines.push(`Render lock: FREE${slotSummary}`);
    if (status.stale.length > 0) {
      lines.push(`  Note:     stale lock from pid ${status.stale.map(s => s.pid).join(', ')} (no longer running) will be cleared on next acquire`);
    }
    lines.push(`  Lock:     ${status.lockFile}`);
  }
  if (status.waiters.length > 0) {
    lines.push('');
    lines.push(`Waiting (${status.waiters.length}):`);
    status.waiters.forEach((w, i) => {
      const waited = w.queuedAt ? formatAge(Date.now() - Date.parse(w.queuedAt)) : '?';
      lines.push(`  ${i + 1}. ${w.project || '(unnamed)'} (pid ${w.pid}) — ${w.command || '(unknown)'} — waiting ${waited}`);
    });
  } else {
    lines.push('  Waiting:  none');
  }
  return lines.join('\n');
}

/** True while a live run holds the project's lock (if project given) or any machine-wide slot (if omitted). */
export function renderBusy(project) {
  if (!project) return lockStatus().busy;
  const h = readJson(projectLockPath(project));
  return Boolean(h && alive(h.pid));
}

/**
 * Take a machine-wide render slot first, then (when a project name is given) the per-project lock.
 * Fixed lock ordering (machine -> project) guarantees two processes can never deadlock against each other.
 */
export async function lockRender(project, options = {}) {
  const releaseMachine = await lockMachine({...options, project: project || options.project || ''});
  let releaseProject = () => {};
  try {
    if (project) releaseProject = await lockProject(project, options);
  } catch (error) {
    releaseMachine();
    throw error;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    try { releaseProject(); } finally { releaseMachine(); }
  };
}

// --- CLI: --status and --run ---
async function runCli(argv) {
  const sep = argv.indexOf('--');
  const own = sep >= 0 ? argv.slice(0, sep) : argv;
  const cmd = sep >= 0 ? argv.slice(sep + 1) : [];

  if (own.includes('--status')) {
    const status = lockStatus();
    if (own.includes('--json')) console.log(JSON.stringify(status, null, 2));
    else console.log(formatLockStatus(status));
    process.exitCode = status.busy ? 1 : 0;
    return;
  }

  if (own.includes('--run')) {
    if (cmd.length === 0) {
      console.error('Usage: node pipeline/lock.mjs --run [--project <name>] [--timeout <minutes>] [--no-wait] -- <command> [args...]');
      process.exitCode = 2;
      return;
    }
    const opt = name => {
      const i = own.indexOf(name);
      return i >= 0 && i + 1 < own.length ? own[i + 1] : undefined;
    };
    const project = opt('--project') || basename(process.cwd());
    const timeoutRaw = opt('--timeout');
    const timeoutMinutes = timeoutRaw !== undefined ? Number(timeoutRaw) : defaultTimeoutMinutes();
    if (!Number.isFinite(timeoutMinutes) || timeoutMinutes <= 0) {
      console.error(`Invalid --timeout value: ${timeoutRaw}`);
      process.exitCode = 2;
      return;
    }
    const wait = !own.includes('--no-wait');
    const [exe, ...exeArgs] = cmd;
    const release = await lockMachine({
      project,
      command: cmd.join(' '),
      wait,
      timeoutMinutes,
      installSignalHandlers: false,
    });
    let child = null;
    const forward = sig => {
      if (child && child.exitCode === null) {
        try { child.kill(sig); } catch {}
      } else {
        release();
        process.exit(130);
      }
    };
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => forward(sig));

    try {
      const exitCode = await new Promise(done => {
        child = spawn(exe, exeArgs, {stdio: 'inherit', env: process.env});
        child.on('error', err => {
          console.error(`Could not run "${exe}": ${err.message}`);
          done(1);
        });
        child.on('close', (code, signal) => {
          if (signal) done(130);
          else done(code ?? 1);
        });
      });
      process.exitCode = exitCode;
    } finally {
      release();
    }
    return;
  }

  console.log([
    'Usage:',
    '  node pipeline/lock.mjs --status [--json]',
    '  node pipeline/lock.mjs --run [--project <name>] [--timeout <minutes>] [--no-wait] -- <command> [args...]',
  ].join('\n'));
  process.exitCode = own.length > 0 && !own.includes('--help') && !own.includes('-h') ? 2 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  runCli(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
