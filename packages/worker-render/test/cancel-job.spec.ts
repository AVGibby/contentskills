import type { Db } from '@contentskills/db';
import { startTestDatabase } from '@contentskills/db/testing';
import { createMemoryStorage, type MemoryStorage } from '@contentskills/storage';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RunCommand } from '../src/run-command';
import { runJob, type JobDeps } from '../src/run-job';

const USER = '9c1b6a7e-5d1c-4a0e-9a53-0d6c3a1f2b22';

describe('runJob cancellation and flush safety', () => {
  let db: Db;
  let storage: MemoryStorage;
  let pipelineDir: string;
  let projectId: string;

  beforeAll(async () => {
    ({ db } = await startTestDatabase());
    storage = createMemoryStorage();
    pipelineDir = mkdtempSync(join(tmpdir(), 'pipeline-cancel-'));
    mkdirSync(join(pipelineDir, 'library/themes/glass'), { recursive: true });
    writeFileSync(join(pipelineDir, 'library/themes/glass/theme.json'), JSON.stringify({ id: 'glass', title: 'Glass' }));

    await db.insertInto('users').values({ id: USER, email: 'cancel@example.com' }).execute();
    const project = await db
      .insertInto('projects')
      .values({ owner_id: USER, name: 'cancel-video', storyboard: JSON.stringify({ title: 'Cancel Test', theme: 'glass', shots: [] }) })
      .returning(['id', 'revision', 'storyboard'])
      .executeTakeFirstOrThrow();
    projectId = project.id;
    await db
      .insertInto('project_revisions')
      .values({ project_id: projectId, revision: project.revision, storyboard: JSON.stringify(project.storyboard), plan: null, source: 'api' })
      .execute();
  });

  afterAll(async () => {
    await db.destroy();
    rmSync(pipelineDir, { recursive: true, force: true });
  });

  it('keeps step null and saves the final cancellation log even when the API flips status to failed before child teardown finishes', async () => {
    const job = await db
      .insertInto('jobs')
      .values({ owner_id: USER, project_id: projectId, kind: 'stills', revision: 1, input: JSON.stringify({}) })
      .returning('id')
      .executeTakeFirstOrThrow();

    const controller = new AbortController();
    const runCommand: RunCommand = async (_cmd, { onOutput, signal }) => {
      onOutput('\n— Drawing frames\nframe 1/10\n');
      await new Promise<void>((resolve) => {
        if (signal?.aborted) return resolve();
        signal?.addEventListener('abort', () => resolve(), { once: true });
      });
      // Simulate the 2s flush interval firing during child process teardown after API already flipped status='failed'.
      onOutput('\nStopped: cancelled by user.\n');
      await sleep(2300);
      return 130;
    };

    const deps: JobDeps = {
      db,
      storage,
      pipelineDir,
      cacheDir: join(pipelineDir, '.worker-cache'),
      runCommand,
      builtinThemes: new Set(['glass']),
      signal: controller.signal,
      log: { info: () => {}, error: () => {} },
    };

    const running = runJob(deps, job.id);
    // Wait until runJob claims the row.
    for (let i = 0; i < 40; i++) {
      const row = await db.selectFrom('jobs').select('status').where('id', '=', job.id).executeTakeFirstOrThrow();
      if (row.status === 'running') break;
      await sleep(25);
    }

    // Simulate POST /v1/jobs/:id/cancel flipping status -> 'failed', step -> null, then aborting the signal.
    await db
      .updateTable('jobs')
      .set({ status: 'failed', finished_at: new Date(), step: null, error: 'Cancelled while rendering.' })
      .where('id', '=', job.id)
      .execute();
    controller.abort();

    await running;

    const finalRow = await db.selectFrom('jobs').selectAll().where('id', '=', job.id).executeTakeFirstOrThrow();
    expect(finalRow.status).toBe('failed');
    expect(finalRow.step).toBeNull();
    expect(finalRow.error).toBe('Cancelled while rendering.');
    expect(finalRow.log).toContain('Stopped: cancelled by user.');
    expect(existsSync(join(pipelineDir, 'projects/cancel-video'))).toBe(false);
  });

  it('skips spawning commands and cleans up the workspace if aborted during preparation', async () => {
    const job = await db
      .insertInto('jobs')
      .values({ owner_id: USER, project_id: projectId, kind: 'stills', revision: 1, input: JSON.stringify({}) })
      .returning('id')
      .executeTakeFirstOrThrow();

    const controller = new AbortController();
    controller.abort();
    let spawned = 0;
    const runCommand: RunCommand = async () => {
      spawned += 1;
      return 0;
    };

    await runJob(
      {
        db,
        storage,
        pipelineDir,
        cacheDir: join(pipelineDir, '.worker-cache'),
        runCommand,
        builtinThemes: new Set(['glass']),
        signal: controller.signal,
        log: { info: () => {}, error: () => {} },
      },
      job.id,
    );

    expect(spawned).toBe(0);
    const finalRow = await db.selectFrom('jobs').selectAll().where('id', '=', job.id).executeTakeFirstOrThrow();
    expect(finalRow.status).toBe('failed');
    expect(finalRow.step).toBeNull();
    expect(finalRow.error).toBe('Cancelled while rendering.');
    expect(existsSync(join(pipelineDir, 'projects/cancel-video'))).toBe(false);
  });
});
