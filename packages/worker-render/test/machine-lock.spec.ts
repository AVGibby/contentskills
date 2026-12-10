import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { pipelineEnv, runPipelineCommand } from '../src/run-command';

const LOCK_SCRIPT = resolve(import.meta.dirname, '../../../pipeline/lock.mjs');
const LOCK_URL = pathToFileURL(LOCK_SCRIPT).href;

type LockModule = {
  lockMachine: (opts?: Record<string, unknown>) => Promise<(() => void) & { slot: number; holderEnv: string }>;
  lockStatus: () => {
    busy: boolean;
    full: boolean;
    maxConcurrent: number;
    activeCount: number;
    holder: { pid: number; project: string; command: string } | null;
    holders: { slot: number; pid: number; project: string; command: string }[];
    waiters: { pid: number; project: string }[];
  };
  formatLockStatus: () => string;
  getMaxConcurrent: () => number;
  setMaxConcurrent: (n: number) => number;
};

const dirs: string[] = [];
const makeLockFile = () => {
  const dir = mkdtempSync(join(tmpdir(), 'cs-machine-lock-test-'));
  dirs.push(dir);
  return join(dir, 'render.lock');
};

afterEach(() => {
  delete process.env.CONTENTSKILLS_RENDER_LOCK;
  delete process.env.CONTENTSKILLS_MACHINE_LOCK_HOLDER;
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function runNode(code: string, env: NodeJS.ProcessEnv): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((done) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c: Buffer) => (stdout += c.toString('utf8')));
    child.stderr.on('data', (c: Buffer) => (stderr += c.toString('utf8')));
    child.on('close', (exitCode) => done({ code: exitCode ?? 1, stdout, stderr }));
  });
}

describe('machine-wide render lock (pipeline/lock.mjs)', () => {
  it('serializes two processes rendering different projects and shows holder + waiter in --status', async () => {
    const lockFile = makeLockFile();
    const logFile = join(lockFile, '..', 'events.log');
    const env = { CONTENTSKILLS_RENDER_LOCK: lockFile };

    const workerCode = (project: string, holdMs: number) => `
      import { appendFileSync } from 'node:fs';
      import { lockMachine } from ${JSON.stringify(LOCK_URL)};
      const release = await lockMachine({ project: ${JSON.stringify(project)}, command: 'make.mjs ${project}', pollMs: 100, remindMs: 250 });
      appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ project: ${JSON.stringify(project)}, event: 'start', at: Date.now() }) + '\\n');
      await new Promise((r) => setTimeout(r, ${holdMs}));
      appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ project: ${JSON.stringify(project)}, event: 'end', at: Date.now() }) + '\\n');
      release();
    `;

    // Start process A first so it holds the lock, then start process B targeting a different project.
    const procA = runNode(workerCode('video-alpha', 900), env);
    await new Promise((r) => setTimeout(r, 250));
    const procB = runNode(workerCode('video-beta', 200), env);
    await new Promise((r) => setTimeout(r, 300));

    // While A holds and B waits, --status must report BUSY, A as holder, and B in Waiting.
    const busyStatus = spawnSync(process.execPath, [LOCK_SCRIPT, '--status'], { env: { ...process.env, ...env }, encoding: 'utf8' });
    expect(busyStatus.status).toBe(1);
    expect(busyStatus.stdout).toContain('Render lock: BUSY');
    expect(busyStatus.stdout).toContain('video-alpha');
    expect(busyStatus.stdout).toContain('Waiting (1):');
    expect(busyStatus.stdout).toContain('video-beta');

    const [resA, resB] = await Promise.all([procA, procB]);
    expect(resA.code).toBe(0);
    expect(resB.code).toBe(0);
    // B saw the initial waiting message and at least one periodic reminder (remindMs: 250).
    expect(resB.stdout).toContain('Waiting for video-alpha');
    expect(resB.stdout).toContain('Still waiting for video-alpha');

    // Timestamps prove strictly non-overlapping execution across different projects.
    const events = readFileSync(logFile, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { project: string; event: string; at: number });
    expect(events.map((e) => `${e.project}:${e.event}`)).toEqual(['video-alpha:start', 'video-alpha:end', 'video-beta:start', 'video-beta:end']);
    expect(events[2]!.at).toBeGreaterThanOrEqual(events[1]!.at);

    // Once both finish, --status reports FREE and exits 0.
    const freeStatus = spawnSync(process.execPath, [LOCK_SCRIPT, '--status'], { env: { ...process.env, ...env }, encoding: 'utf8' });
    expect(freeStatus.status).toBe(0);
    expect(freeStatus.stdout).toContain('Render lock: FREE');
    expect(freeStatus.stdout).toContain('Waiting:  none');
  });

  it('supports --run for external commands, forwards exit codes, and releases lock on failure', async () => {
    const lockFile = makeLockFile();
    const env = { ...process.env, CONTENTSKILLS_RENDER_LOCK: lockFile };

    const ok = spawnSync(process.execPath, [LOCK_SCRIPT, '--run', '--project', 'short-01', '--', process.execPath, '-e', 'console.log("ran-ok")'], { env, encoding: 'utf8' });
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain('ran-ok');
    expect(existsSync(lockFile)).toBe(false);

    const fail = spawnSync(process.execPath, [LOCK_SCRIPT, '--run', '--project', 'short-02', '--', process.execPath, '-e', 'process.exit(7)'], { env, encoding: 'utf8' });
    expect(fail.status).toBe(7);
    expect(existsSync(lockFile)).toBe(false);
  });

  it('allows in-process and child-process re-entrancy without deadlock or premature unlock', async () => {
    const lockFile = makeLockFile();
    process.env.CONTENTSKILLS_RENDER_LOCK = lockFile;
    const mod = (await import(LOCK_URL)) as LockModule;

    const outer = await mod.lockMachine({ project: 'parent-video', command: 'make.mjs parent-video', installSignalHandlers: false });
    try {
      // Nested in-process acquire/release must keep the outer lock intact.
      const inner = await mod.lockMachine({ project: 'parent-video', command: 'combine.mjs parent-video', installSignalHandlers: false });
      inner();
      expect(existsSync(lockFile)).toBe(true);
      expect(mod.lockStatus().busy).toBe(true);

      // Child process inherits parent's live lock via CONTENTSKILLS_MACHINE_LOCK_HOLDER and does not unlink it.
      const child = await runNode(
        `import { lockMachine } from ${JSON.stringify(LOCK_URL)};
         const rel = await lockMachine({ project: 'parent-video', command: 'footage.mjs', wait: false });
         rel();
         console.log('child-ok');`,
        { CONTENTSKILLS_RENDER_LOCK: lockFile, CONTENTSKILLS_MACHINE_LOCK_HOLDER: process.env.CONTENTSKILLS_MACHINE_LOCK_HOLDER },
      );
      expect(child.code).toBe(0);
      expect(child.stdout).toContain('child-ok');
      expect(existsSync(lockFile)).toBe(true);
    } finally {
      outer();
    }
    expect(existsSync(lockFile)).toBe(false);
  });

  it('takes over a stale dead-PID lock and refuses immediately with --no-wait when held by a live PID', async () => {
    const lockFile = makeLockFile();
    // Stale lock with a PID that does not exist.
    writeFileSync(lockFile, JSON.stringify({ pid: 99999999, token: 'dead-token', project: 'crashed-video', command: 'make.mjs crashed-video', started: new Date().toISOString() }) + '\n');

    const took = spawnSync(process.execPath, [LOCK_SCRIPT, '--run', '--project', 'fresh-video', '--', process.execPath, '-e', 'console.log("recovered")'], {
      env: { ...process.env, CONTENTSKILLS_RENDER_LOCK: lockFile },
      encoding: 'utf8',
    });
    expect(took.status).toBe(0);
    expect(took.stdout).toContain('Taking over a stale render lock');
    expect(took.stdout).toContain('recovered');

    // Live lock + --no-wait fails immediately with holder info.
    process.env.CONTENTSKILLS_RENDER_LOCK = lockFile;
    const mod = (await import(LOCK_URL)) as LockModule;
    const release = await mod.lockMachine({ project: 'live-video', command: 'make.mjs live-video', installSignalHandlers: false });
    try {
      const blocked = spawnSync(process.execPath, [LOCK_SCRIPT, '--run', '--no-wait', '--project', 'impatient', '--', process.execPath, '-e', 'console.log("nope")'], {
        env: { ...process.env, CONTENTSKILLS_RENDER_LOCK: lockFile, CONTENTSKILLS_MACHINE_LOCK_HOLDER: '' },
        encoding: 'utf8',
      });
      expect(blocked.status).toBe(1);
      expect(blocked.stderr).toContain('live-video');
      expect(blocked.stderr).toContain(String(process.pid));
    } finally {
      release();
    }
  });

  it('waits on a freshly created 0-byte lock file instead of immediately unlinking it', async () => {
    const lockFile = makeLockFile();
    writeFileSync(lockFile, ''); // freshly created empty file (< 2s old)
    setTimeout(() => {
      rmSync(lockFile, { force: true });
    }, 350);

    const started = Date.now();
    const res = await runNode(
      `import { lockMachine } from ${JSON.stringify(LOCK_URL)};
       const rel = await lockMachine({ project: 'patient-video', pollMs: 100 });
       rel();`,
      { CONTENTSKILLS_RENDER_LOCK: lockFile },
    );
    expect(res.code).toBe(0);
    expect(Date.now() - started).toBeGreaterThanOrEqual(250);
  });

  it('passes lock and Windows home/temp env vars through pipelineEnv while keeping secrets scrubbed', () => {
    const clean = pipelineEnv({
      PATH: '/usr/bin',
      USERPROFILE: 'C:\\Users\\alice',
      TEMP: 'C:\\Users\\alice\\AppData\\Local\\Temp',
      CONTENTSKILLS_RENDER_LOCK: 'C:\\Users\\alice\\.contentskills\\render.lock',
      CONTENTSKILLS_MACHINE_LOCK_HOLDER: '1234:tok',
      SUPABASE_DB_SECRET_KEY: 'top-secret',
      REDIS_URL: 'redis://secret',
    });
    expect(clean.USERPROFILE).toBe('C:\\Users\\alice');
    expect(clean.TEMP).toBe('C:\\Users\\alice\\AppData\\Local\\Temp');
    expect(clean.CONTENTSKILLS_RENDER_LOCK).toBe('C:\\Users\\alice\\.contentskills\\render.lock');
    expect(clean.CONTENTSKILLS_MACHINE_LOCK_HOLDER).toBe('1234:tok');
    expect(clean.SUPABASE_DB_SECRET_KEY).toBeUndefined();
    expect(clean.REDIS_URL).toBeUndefined();
  });

  it('supports multi-slot concurrency (1..4), exclusive slots in one process, and safe dial-down', async () => {
    const lockFile = makeLockFile();
    process.env.CONTENTSKILLS_RENDER_LOCK = lockFile;
    const mod = (await import(LOCK_URL)) as LockModule;

    expect(mod.getMaxConcurrent()).toBe(1);
    expect(mod.setMaxConcurrent(2)).toBe(2);
    expect(mod.getMaxConcurrent()).toBe(2);

    const slot1 = await mod.lockMachine({ project: 'video-1', command: 'job:make', exclusiveSlot: true, installSignalHandlers: false });
    const slot2 = await mod.lockMachine({ project: 'video-2', command: 'job:stills', exclusiveSlot: true, installSignalHandlers: false });
    try {
      expect(slot1.slot).toBe(1);
      expect(slot2.slot).toBe(2);
      expect(slot1.holderEnv).not.toBe(slot2.holderEnv);
      const status = mod.lockStatus();
      expect(status.activeCount).toBe(2);
      expect(status.full).toBe(true);
      expect(mod.formatLockStatus()).toContain('BUSY (2/2 slots)');

      // A 3rd process with --no-wait is refused while both slots are held.
      const blocked = spawnSync(process.execPath, [LOCK_SCRIPT, '--run', '--no-wait', '--project', 'video-3', '--', process.execPath, '-e', 'console.log("x")'], {
        env: { ...process.env, CONTENTSKILLS_RENDER_LOCK: lockFile, CONTENTSKILLS_MACHINE_LOCK_HOLDER: '' },
        encoding: 'utf8',
      });
      expect(blocked.status).toBe(1);

      // Dial down to 1 while 2 slots are active, then release slot 1 -> slot 2 is STILL active, so a new acquire must STILL be blocked!
      expect(mod.setMaxConcurrent(1)).toBe(1);
      slot1();
      expect(mod.lockStatus().activeCount).toBe(1);
      expect(mod.lockStatus().full).toBe(true);
      const stillBlocked = spawnSync(process.execPath, [LOCK_SCRIPT, '--run', '--no-wait', '--project', 'video-3', '--', process.execPath, '-e', 'console.log("x")'], {
        env: { ...process.env, CONTENTSKILLS_RENDER_LOCK: lockFile, CONTENTSKILLS_MACHINE_LOCK_HOLDER: '' },
        encoding: 'utf8',
      });
      expect(stillBlocked.status).toBe(1);
    } finally {
      slot1();
      slot2();
    }
    expect(mod.lockStatus().busy).toBe(false);
  });

  it('aborts a running pipeline command cleanly when its AbortSignal fires', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cs-abort-test-'));
    dirs.push(dir);
    const pipeDir = join(dir, 'pipeline');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(pipeDir, { recursive: true });
    writeFileSync(join(pipeDir, 'slow.mjs'), 'setTimeout(() => console.log("never"), 30000);\n');

    const controller = new AbortController();
    let out = '';
    setTimeout(() => controller.abort(), 250);
    const started = Date.now();
    const code = await runPipelineCommand({ label: 'Slow', script: 'slow.mjs', args: [] }, { pipelineDir: dir, onOutput: (chunk) => (out += chunk), signal: controller.signal });
    expect(code).toBe(130);
    expect(out).toContain('cancelled by user');
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
