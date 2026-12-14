import type { Db } from '@contentskills/db';
import { startTestDatabase } from '@contentskills/db/testing';
import { createMemoryStorage, type MemoryStorage } from '@contentskills/storage';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RunCommand } from '../src/run-command';
import { runJob, type JobDeps } from '../src/run-job';

const USER = '4c7b6a7e-5d1c-4a0e-9a53-0d6c3a1f2b33';

describe('native per-brand auto-approve quality gate', () => {
  let db: Db;
  let storage: MemoryStorage;
  let pipelineDir: string;

  beforeAll(async () => {
    ({ db } = await startTestDatabase());
    storage = createMemoryStorage();
    pipelineDir = mkdtempSync(join(tmpdir(), 'pipeline-auto-approve-'));
    mkdirSync(join(pipelineDir, 'library/themes/glass'), { recursive: true });
    writeFileSync(join(pipelineDir, 'library/themes/glass/theme.json'), JSON.stringify({ id: 'glass', title: 'Glass' }));

    await db.insertInto('users').values({ id: USER, email: 'auto@example.com' }).execute();
    await db
      .insertInto('brands')
      .values([
        { owner_id: USER, slug: 'bite-sized-finance', workspace_slug: 'bite-sized-finance', display_name: 'Bite-Sized Finance', handle: '@bitesizedfinance', auto_approve: true, is_default: false },
        { owner_id: USER, slug: 'ape-chill-music', workspace_slug: 'ape-chill-music', display_name: 'Ape Chill Music', handle: '@apechillmusic', auto_approve: true, is_default: false },
        { owner_id: USER, slug: 'manual-brand', workspace_slug: 'manual-brand', display_name: 'Manual Brand', handle: '@manualbrand', auto_approve: false, is_default: true },
      ])
      .execute();
  });

  afterAll(async () => {
    await db.destroy();
    rmSync(pipelineDir, { recursive: true, force: true });
  });

  async function seedProject(name: string, brand?: string) {
    const storyboard = { title: name, theme: 'glass', ...(brand ? { brand } : {}), shots: [] };
    const project = await db
      .insertInto('projects')
      .values({ owner_id: USER, name, storyboard: JSON.stringify(storyboard) })
      .returning(['id', 'revision'])
      .executeTakeFirstOrThrow();
    await db
      .insertInto('project_revisions')
      .values({ project_id: project.id, revision: project.revision, storyboard: JSON.stringify(storyboard), plan: null, source: 'mcp' })
      .execute();
    return project.id;
  }

  function makeDeps(opts: { qaJson?: Record<string, unknown>; stdout?: string; lufs?: number | null }): JobDeps {
    const runCommand: RunCommand = async (cmd, { pipelineDir: dir, onOutput }) => {
      const projectName = cmd.args[0]!;
      const outDir = join(dir, 'projects', projectName, 'out');
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, 'cut.mp4'), 'fake-mp4-bytes');
      if (opts.qaJson) writeFileSync(join(outDir, 'qa.json'), JSON.stringify(opts.qaJson));
      if (opts.stdout) onOutput(opts.stdout);
      return 0;
    };
    return {
      db,
      storage,
      pipelineDir,
      cacheDir: join(pipelineDir, '.worker-cache'),
      runCommand,
      builtinThemes: new Set(['glass']),
      measureLufs: async () => opts.lufs ?? -14,
      log: { info: () => undefined, error: () => undefined },
    };
  }

  it('auto-approves Bite-Sized Finance as system when QA has 0 FAILs and logs to approval_log', async () => {
    const projectId = await seedProject('bsf-ep99-en');
    const job = await db
      .insertInto('jobs')
      .values({ owner_id: USER, project_id: projectId, kind: 'make', revision: 1, input: JSON.stringify({}) })
      .returning('id')
      .executeTakeFirstOrThrow();

    await runJob(makeDeps({ qaJson: { ok: true, checks: [{ name: 'duration', status: 'pass' }] } }), job.id);

    const updatedJob = await db.selectFrom('jobs').selectAll().where('id', '=', job.id).executeTakeFirstOrThrow();
    expect(updatedJob.status).toBe('succeeded');

    const proj = await db.selectFrom('projects').select(['approved_revision', 'approved_at', 'approved_by']).where('id', '=', projectId).executeTakeFirstOrThrow();
    expect(proj.approved_revision).toBe(1);
    expect(proj.approved_at).toBeTruthy();
    expect(proj.approved_by).toBe('system');

    const logs = await db.selectFrom('approval_log').selectAll().where('project_id', '=', projectId).execute();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ brand_slug: 'bite-sized-finance', revision: 1, approver: 'system' });
  });

  it('keeps Bite-Sized Finance video unapproved and flagged when QA reports a FAIL', async () => {
    const projectId = await seedProject('bsf-ep99-fail');
    const job = await db
      .insertInto('jobs')
      .values({ owner_id: USER, project_id: projectId, kind: 'make', revision: 1, input: JSON.stringify({}) })
      .returning('id')
      .executeTakeFirstOrThrow();

    await runJob(makeDeps({ qaJson: { ok: false, checks: [{ name: 'captions', status: 'fail', message: 'overlap' }] } }), job.id);

    const updatedJob = await db.selectFrom('jobs').selectAll().where('id', '=', job.id).executeTakeFirstOrThrow();
    expect(updatedJob.status).toBe('failed');
    expect(updatedJob.error).toContain('QA check failed');

    const proj = await db.selectFrom('projects').select(['approved_revision', 'approved_by']).where('id', '=', projectId).executeTakeFirstOrThrow();
    expect(proj.approved_revision).toBeNull();
    expect(proj.approved_by).toBeNull();

    const logs = await db.selectFrom('approval_log').selectAll().where('project_id', '=', projectId).execute();
    expect(logs).toHaveLength(0);
  });

  it('enforces > -20 LUFS for Ape Chill Music (passes at -14.5, fails at -23.0)', async () => {
    const passId = await seedProject('acm-pass-01', 'ape-chill-music');
    const passJob = await db
      .insertInto('jobs')
      .values({ owner_id: USER, project_id: passId, kind: 'make', revision: 1, input: JSON.stringify({}) })
      .returning('id')
      .executeTakeFirstOrThrow();

    await runJob(makeDeps({ lufs: -14.5 }), passJob.id);
    const passProj = await db.selectFrom('projects').select(['approved_revision', 'approved_by']).where('id', '=', passId).executeTakeFirstOrThrow();
    expect(passProj).toMatchObject({ approved_revision: 1, approved_by: 'system' });

    const failId = await seedProject('acm-quiet-02', 'ape-chill-music');
    const failJob = await db
      .insertInto('jobs')
      .values({ owner_id: USER, project_id: failId, kind: 'make', revision: 1, input: JSON.stringify({}) })
      .returning('id')
      .executeTakeFirstOrThrow();

    await runJob(makeDeps({ lufs: -23.0 }), failJob.id);
    const failJobRow = await db.selectFrom('jobs').selectAll().where('id', '=', failJob.id).executeTakeFirstOrThrow();
    expect(failJobRow.status).toBe('failed');
    expect(failJobRow.error).toContain('-20 LUFS');

    const failProj = await db.selectFrom('projects').select(['approved_revision', 'approved_by']).where('id', '=', failId).executeTakeFirstOrThrow();
    expect(failProj.approved_revision).toBeNull();
  });

  it('never auto-approves brands with auto_approve = false', async () => {
    const projectId = await seedProject('manual-video-01', 'manual-brand');
    const job = await db
      .insertInto('jobs')
      .values({ owner_id: USER, project_id: projectId, kind: 'lean', revision: 1, input: JSON.stringify({}) })
      .returning('id')
      .executeTakeFirstOrThrow();

    await runJob(makeDeps({ qaJson: { ok: true } }), job.id);

    const proj = await db.selectFrom('projects').select(['approved_revision', 'approved_by']).where('id', '=', projectId).executeTakeFirstOrThrow();
    expect(proj.approved_revision).toBeNull();
    expect(proj.approved_by).toBeNull();
    const logs = await db.selectFrom('approval_log').selectAll().where('project_id', '=', projectId).execute();
    expect(logs).toHaveLength(0);
  });
});
