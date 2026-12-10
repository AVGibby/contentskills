#!/usr/bin/env node
// Machine-wide and per-project render locks.
//
// Only one render runs on this machine at a time so heavy Chrome/FFmpeg/Python jobs never fight over CPU, GPU or RAM,
// and two runs of the same project never overwrite each other's scratch files under projects/<name>/out/.
//
// Machine lock path: ~/.contentskills/render.lock (override with CONTENTSKILLS_RENDER_LOCK; set "off" to disable).
// Waiting processes register in ~/.contentskills/render.waiters/ so `--status` shows who holds the lock and who is waiting.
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

/** Canonical machine-wide render lock path, identical across .pipeline/, .pipeline-quick/, repo root, and external scripts. */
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

function projectLockPath(project) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  return join(root, 'projects', project, 'out', '.make.lock');
}

function parseInherited(envKey, expectedProject = null) {
  const raw = process.env[envKey];
  if (!raw) return null;
  if (expectedProject !== null) {
    const parts = raw.split(':');
    if (parts.length < 3) return null;
    const token = parts.pop();
    const pid = Number(parts.pop());
    const project = parts.join(':');
    return project === expectedProject && Number.isInteger(pid) && token ? {pid, token} : null;
  }
  const idx = raw.indexOf(':');
  if (idx <= 0) return null;
  const pid = Number(raw.slice(0, idx)), token = raw.slice(idx + 1);
  return Number.isInteger(pid) && token ? {pid, token} : null;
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

async function acquireFileLock(file, {
  project = '',
  command = '',
  envKey,
  envProject = null,
  waitersDir = null,
  wait = !process.argv.includes('--no-wait'),
  timeoutMinutes = defaultTimeoutMinutes(),
  pollMs = 1000,
  remindMs = 60_000,
  quiet = false,
  installSignalHandlers = true,
  onWait = null,
} = {}) {
  if (!file) return () => {};
  const resolved = resolve(file);

  // 1. In-process re-entrancy: ref-count so inner calls never overwrite or early-release the outer lock.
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

  // 2. Child-process re-entrancy: if our parent holds this exact live lock, inherit it as a no-op.
  const inherited = envKey ? parseInherited(envKey, envProject) : null;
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

  try {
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
        // Freshly opened lock file still being written by another process: wait briefly instead of unlinking.
        let age = HALF_WRITTEN_GRACE_MS + 1;
        try { age = Date.now() - statSync(resolved).mtimeMs; } catch {}
        if (age < HALF_WRITTEN_GRACE_MS) { await sleep(200); continue; }
        removeStaleLock(resolved);
        continue;
      }

      if (!alive(h.pid)) {
        if (removeStaleLock(resolved) && !quiet) {
          console.log(`Taking over a stale render lock${h.project ? ` from ${h.project}` : ''} (pid ${h.pid}, no longer running).`);
        }
        continue;
      }

      const label = h.project || 'another render';
      const who = `${label}, pid ${h.pid} (${h.command || 'render'}, started ${h.started})`;
      if (!wait) throw Error(`Stopped: render lock is held by ${who}. Wait for it to finish, or stop it, then run this again.`);
      if (Date.now() > deadline) throw Error(`Stopped after waiting ${timeoutMinutes} min: render lock is still held by ${who}.`);

      if (waitersDir && !waiterFile) {
        try {
          mkdirSync(waitersDir, {recursive: true});
          const wf = join(waitersDir, `${Date.now()}-${process.pid}-${token.slice(0, 8)}.json`);
          writeFileSync(wf, JSON.stringify({
            pid: process.pid,
            token,
            project: me.project,
            command: me.command,
            cwd: me.cwd,
            queuedAt: new Date().toISOString(),
          }) + '\n');
          waiterFile = wf;
        } catch {}
      }

      const holderKey = `${h.pid}:${h.token ?? ''}`;
      const now = Date.now();
      const elapsed = now - startedWaitingAt;
      if (holderKey !== lastHolderKey) {
        lastHolderKey = holderKey;
        lastRemindAt = now;
        if (!quiet) console.log(`Waiting for ${label}, pid ${h.pid} (${h.command || 'render'}, started ${h.started}). (--no-wait stops instead.)`);
        onWait?.(h, elapsed);
      } else if (now - lastRemindAt >= remindMs) {
        lastRemindAt = now;
        if (!quiet) console.log(`Still waiting for ${label}, pid ${h.pid} (${formatAge(elapsed)} elapsed).`);
        onWait?.(h, elapsed);
      }

      await sleep(pollMs);
    }
  } finally {
    clearWaiter();
    process.removeListener('exit', onWaitExit);
  }

  const prevEnv = envKey ? process.env[envKey] : undefined;
  if (envKey) {
    process.env[envKey] = envProject !== null ? `${envProject}:${process.pid}:${token}` : `${process.pid}:${token}`;
  }

  let released = false;
  const sigHandlers = [];
  const onExit = () => releaseFile();

  function releaseFile() {
    if (released) return;
    released = true;
    held.delete(resolved);
    process.removeListener('exit', onExit);
    for (const [sig, fn] of sigHandlers) process.removeListener(sig, fn);
    if (envKey) {
      if (prevEnv === undefined) delete process.env[envKey];
      else process.env[envKey] = prevEnv;
    }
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

/** Snapshot of the machine-wide render lock and live queued waiters. */
export function lockStatus() {
  const lockFile = machineLockPath();
  if (!lockFile) return {busy: false, disabled: true, lockFile: null, holder: null, stale: null, waiters: []};
  const raw = readJson(lockFile);
  const liveHolder = raw && alive(raw.pid) ? raw : null;
  const stale = raw && !liveHolder ? raw : null;
  const waiters = listWaiters(waitersDirFor(lockFile), {prune: true});
  return {busy: Boolean(liveHolder), disabled: false, lockFile, holder: liveHolder, stale, waiters};
}

/** Plain-text summary of who holds the machine lock and what is waiting. */
export function formatLockStatus(status = lockStatus()) {
  if (status.disabled) return 'Render lock: DISABLED (CONTENTSKILLS_RENDER_LOCK=off)';
  const lines = [];
  if (status.busy && status.holder) {
    const h = status.holder;
    const age = h.started ? ` (${formatAge(Date.now() - Date.parse(h.started))} ago)` : '';
    lines.push('Render lock: BUSY');
    lines.push(`  Holding:  ${h.project || '(unnamed)'} (pid ${h.pid})`);
    lines.push(`  Command:  ${h.command || '(unknown)'}`);
    lines.push(`  Started:  ${h.started || '(unknown)'}${age}`);
    lines.push(`  Lock:     ${status.lockFile}`);
  } else {
    lines.push('Render lock: FREE');
    if (status.stale) lines.push(`  Note:     stale lock from pid ${status.stale.pid} (no longer running) will be cleared on next acquire`);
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

/** True while a live run holds the project's lock (if project given) or the machine-wide lock (if omitted). */
export function renderBusy(project) {
  if (!project) return lockStatus().busy;
  const h = readJson(projectLockPath(project));
  return Boolean(h && alive(h.pid));
}

/** Take the machine-wide render lock, waiting for any active render on this computer to finish. */
export async function lockMachine(options = {}) {
  const file = machineLockPath();
  if (!file) return () => {};
  return acquireFileLock(file, {
    ...options,
    envKey: MACHINE_ENV,
    envProject: null,
    waitersDir: waitersDirFor(file),
  });
}

/** Take the per-project render lock (projects/<name>/out/.make.lock), waiting if another run holds it. */
export async function lockProject(project, options = {}) {
  if (!project) return () => {};
  return acquireFileLock(projectLockPath(project), {
    ...options,
    project,
    envKey: PROJECT_ENV,
    envProject: project,
    waitersDir: null,
  });
}

/**
 * Take the machine-wide render lock first, then (when a project name is given) the per-project lock.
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
