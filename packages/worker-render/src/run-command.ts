import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { PipelineCommand } from './commands';

export type RunCommand = (
  command: PipelineCommand,
  options: { pipelineDir: string; onOutput: (chunk: string) => void; env?: Record<string, string>; timeoutMs?: number; signal?: AbortSignal },
) => Promise<number>;

/** The only variables a pipeline process may see. Never the worker's database or storage secrets. */
const PASSED = ['PATH', 'HOME', 'USERPROFILE', 'LANG', 'LC_ALL', 'TMPDIR', 'TEMP', 'TMP', 'TZ', 'CHROME_PATH', 'CHROME_BIN', 'CHROME_SANDBOX', 'DISPLAY', 'XAUTHORITY', 'UV_CACHE_DIR', 'XDG_CACHE_HOME'];

const IS_WIN = process.platform === 'win32';
const WINDOWS_HELPER_DIR = resolve(import.meta.dirname, '../windows');
const WINDOWS_NODE_PRELOAD = join(WINDOWS_HELPER_DIR, 'hide-child-windows.cjs');

export function pipelineEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(source)) {
    if (value !== undefined && (PASSED.includes(name) || name.startsWith('CONTENTSKILLS_'))) env[name] = value;
  }
  return env;
}

/** Runs one pipeline script as a child process and reports its exit code. */
export const runPipelineCommand: RunCommand = (command, { pipelineDir, onOutput, env, timeoutMs, signal }) =>
  new Promise((resolvePromise, reject) => {
    if (signal?.aborted) {
      onOutput('\nStopped: cancelled by user.\n');
      return resolvePromise(130);
    }
    const childEnv: NodeJS.ProcessEnv = { ...pipelineEnv(), ...env };
    const nodeArgs: string[] = [];
    // On Windows, keep the pipeline script and every nested Node/Python/FFmpeg child console window hidden.
    if (IS_WIN && existsSync(WINDOWS_NODE_PRELOAD)) {
      nodeArgs.push('-r', WINDOWS_NODE_PRELOAD);
      const quotedPreload = WINDOWS_NODE_PRELOAD.includes(' ') ? `"${WINDOWS_NODE_PRELOAD}"` : WINDOWS_NODE_PRELOAD;
      childEnv.NODE_OPTIONS = [childEnv.NODE_OPTIONS, `--require=${quotedPreload}`].filter(Boolean).join(' ');
      childEnv.PYTHONPATH = [WINDOWS_HELPER_DIR, childEnv.PYTHONPATH].filter(Boolean).join(';');
    }
    const child = spawn(process.execPath, [...nodeArgs, join(pipelineDir, 'pipeline', command.script), ...command.args], {
      cwd: pipelineDir,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      // Its own process group on Unix so a stuck render can be stopped with its children; on Windows detached:true pops up a console window.
      detached: !IS_WIN,
      windowsHide: true,
    });
    const killTree = () => {
      try {
        if (child.pid && IS_WIN) {
          spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
        } else if (child.pid) {
          process.kill(-child.pid, 'SIGKILL');
        }
      } catch {
        child.kill('SIGKILL');
      }
    };
    const onAbort = () => {
      onOutput('\nStopped: cancelled by user.\n');
      killTree();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    // A piece or shader a user wrote may never finish; no job may hold a worker for ever.
    const timer = timeoutMs
      ? setTimeout(() => {
          onOutput(`\nStopped: the job ran for more than ${Math.round(timeoutMs / 60000)} minutes.\n`);
          killTree();
        }, timeoutMs)
      : null;
    child.on('close', () => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    });
    child.stdout.on('data', (chunk: Buffer) => onOutput(chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => onOutput(chunk.toString('utf8')));
    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.on('close', (code) => resolvePromise(signal?.aborted ? 130 : (code ?? 1)));
  });
