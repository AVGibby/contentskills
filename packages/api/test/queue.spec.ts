import faceless from '../../engine/test/fixtures/faceless-ai-voice.storyboard.json' with { type: 'json' };
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sign, startHarness, USER_A, USER_B, type Harness } from './harness';

describe('render queue API', () => {
  let h: Harness;
  let userA: string;
  let userB: string;
  let maxConcurrent = 1;
  let paused = false;
  const aborted: string[] = [];

  beforeAll(async () => {
    h = await startHarness({
      localControl: {
        status: () => ({
          busy: false,
          full: false,
          maxConcurrent,
          activeCount: 0,
          holders: [{ slot: 1, pid: 99999, project: 'ext-short', command: 'python tools/make_short.py', started: new Date().toISOString(), external: true }],
          waiters: [],
        }),
        setMaxConcurrent: (n) => {
          maxConcurrent = n;
          return maxConcurrent;
        },
        cancelRunning: (jobId) => {
          aborted.push(jobId);
          return true;
        },
        isPaused: () => paused,
        setPaused: (next) => {
          paused = next;
          return paused;
        },
      },
    });
    userA = await sign(USER_A);
    userB = await sign(USER_B);
    h.as(userA);
  });

  afterAll(async () => {
    await h.close();
  });

  it('lists queued jobs in order, reorders them across projects, isolates users, cancels queued & running jobs, and adjusts concurrency', async () => {
    // Create 3 projects and queue 1 stills job on each.
    for (const slug of ['queue-a', 'queue-b', 'queue-c']) {
      expect((await h.api.projects.create({ body: { name: slug, storyboard: faceless as Record<string, unknown> } })).ok).toBe(true);
    }
    const jobA = await h.api.jobs.start({ params: { name: 'queue-a' }, body: { kind: 'stills' } });
    const jobB = await h.api.jobs.start({ params: { name: 'queue-b' }, body: { kind: 'stills' } });
    const jobC = await h.api.jobs.start({ params: { name: 'queue-c' }, body: { kind: 'stills' } });
    if (!jobA.ok || !jobB.ok || !jobC.ok) throw new Error('failed to start test jobs');

    const initial = await h.api.jobs.queue();
    expect(initial.ok && initial.data.queued.map((j) => j.project)).toEqual(['queue-a', 'queue-b', 'queue-c']);
    expect(initial.ok && initial.data.maxConcurrent).toBe(1);
    expect(initial.ok && initial.data.canAdjustConcurrency).toBe(true);
    expect(initial.ok && initial.data.lock?.holders[0]).toMatchObject({ project: 'ext-short', external: true });

    // Reorder: C first, then A, leaving B last.
    const reordered = await h.api.jobs.reorder({ body: { ids: [jobC.data.id, jobA.data.id] } });
    expect(reordered.ok && reordered.data.queued.map((j) => j.project)).toEqual(['queue-c', 'queue-a', 'queue-b']);

    // Persisted on subsequent GET /v1/queue.
    const afterReorder = await h.api.jobs.queue();
    expect(afterReorder.ok && afterReorder.data.queued.map((j) => j.project)).toEqual(['queue-c', 'queue-a', 'queue-b']);

    // Second user cannot see, reorder, or cancel User A's jobs (strict owner_id isolation).
    h.as(userB);
    const userBQueue = await h.api.jobs.queue();
    expect(userBQueue.ok && userBQueue.data.queued).toHaveLength(0);
    expect((await h.api.jobs.reorder({ body: { ids: [jobA.data.id] } })).status).toBe(404);
    expect((await h.api.jobs.cancel({ params: { id: jobA.data.id } })).status).toBe(404);
    h.as(userA);

    // Cancel a queued job.
    const cancelledQueued = await h.api.jobs.cancel({ params: { id: jobB.data.id } });
    expect(cancelledQueued).toMatchObject({ ok: true, data: { id: jobB.data.id, status: 'failed', error: 'Cancelled from the render queue.' } });
    // Cancelling again returns 409.
    expect((await h.api.jobs.cancel({ params: { id: jobB.data.id } })).status).toBe(409);

    // Mark jobC as running, then cancel it and verify cancelRunning was invoked.
    await h.db.updateTable('jobs').set({ status: 'running', started_at: new Date(), heartbeat_at: new Date() }).where('id', '=', jobC.data.id).execute();
    const cancelledRunning = await h.api.jobs.cancel({ params: { id: jobC.data.id } });
    expect(cancelledRunning).toMatchObject({ ok: true, data: { id: jobC.data.id, status: 'failed', error: 'Cancelled while rendering.' } });
    expect(aborted).toContain(jobC.data.id);

    // Adjust allowable concurrent renders within bounds (1..4) and reject out-of-range values.
    expect((await h.api.jobs.updateSettings({ body: { maxConcurrent: 2 } }))).toMatchObject({ ok: true, data: { maxConcurrent: 2 } });
    expect((await h.api.jobs.queue())).toMatchObject({ ok: true, data: { maxConcurrent: 2 } });
    expect((await h.api.jobs.updateSettings({ body: { maxConcurrent: 0 } })).status).toBe(400);
    expect((await h.api.jobs.updateSettings({ body: { maxConcurrent: 5 } })).status).toBe(400);
    expect((await h.api.jobs.updateSettings({ body: { maxConcurrent: 1 } }))).toMatchObject({ ok: true, data: { maxConcurrent: 1 } });

    // Pause after current keeps running jobs alive and preserves queued order; pause & stop stops running jobs while keeping queued jobs intact; resume unpauses.
    const jobD = await h.api.jobs.start({ params: { name: 'queue-b' }, body: { kind: 'stills' } });
    if (!jobD.ok) throw new Error('failed to start jobD');
    await h.db.updateTable('jobs').set({ status: 'running', started_at: new Date(), heartbeat_at: new Date() }).where('id', '=', jobA.data.id).execute();

    const pausedAfter = await h.api.jobs.pause({ body: { mode: 'after_current' } });
    expect(pausedAfter.ok && pausedAfter.data.paused).toBe(true);
    expect(pausedAfter.ok && pausedAfter.data.running.map((j) => j.id)).toContain(jobA.data.id);
    expect(pausedAfter.ok && pausedAfter.data.queued.map((j) => j.id)).toContain(jobD.data.id);

    const pausedStop = await h.api.jobs.pause({ body: { mode: 'stop_current' } });
    expect(pausedStop.ok && pausedStop.data.paused).toBe(true);
    expect(pausedStop.ok && pausedStop.data.running).toHaveLength(0);
    expect(pausedStop.ok && pausedStop.data.queued.map((j) => j.id)).toContain(jobD.data.id);
    expect(aborted).toContain(jobA.data.id);

    const resumed = await h.api.jobs.resume();
    expect(resumed.ok && resumed.data.paused).toBe(false);
    expect(resumed.ok && resumed.data.queued.map((j) => j.id)).toContain(jobD.data.id);
  });

  it('resolves the right brand on carousel queue jobs even when a legacy default-workspace brand is no longer primary', async () => {
    // Seed User A's legacy primary brand (workspace_slug = 'default') and then promote a second brand to primary.
    await h.api.settings.updateBrandBrief({ body: { brief: '# Brand\n**Display Name:** Legacy Studio\n**Locked Handle:** `@legacystudio`\n' } });
    const initialBrands = await h.api.brand.listBrands();
    expect(initialBrands.ok && initialBrands.data.brands[0]?.slug).toBe('legacystudio');

    expect((await h.api.brand.createBrand({ body: { slug: 'acme-studio', displayName: 'Acme Studio', handle: '@acmestudio' } })).ok).toBe(true);
    expect((await h.api.brand.setPrimaryBrand({ params: { slug: 'acme-studio' } })).ok).toBe(true);

    // Write carousel inputs into Legacy Studio (whose workspace_slug is still 'default') and start a carousel render.
    expect(
      (await h.api.brand.writeText({
        body: { brand: 'legacystudio', path: 'style/carousels/clean/style.json', text: '{"name":"Clean"}' },
      })).ok,
    ).toBe(true);
    expect(
      (await h.api.brand.writeText({
        body: { brand: 'legacystudio', path: 'weeks/2026-12-07/01-mon/slides.json', text: '{"slides":[]}' },
      })).ok,
    ).toBe(true);

    const started = await h.api.brand.renderCarousel({
      body: {
        brand: 'legacystudio',
        style: 'style/carousels/clean/style.json',
        slides: 'weeks/2026-12-07/01-mon/slides.json',
        out: 'weeks/2026-12-07/01-mon',
      },
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const queue = await h.api.jobs.queue();
    expect(queue.ok).toBe(true);
    if (!queue.ok) return;
    const carouselItem = queue.data.queued.find((j) => j.id === started.data.id);
    expect(carouselItem?.brand?.slug).toBe('legacystudio');
    expect(carouselItem?.brand?.displayName).toBe('Legacy Studio');
    expect(carouselItem?.projectTitle).toBe('Legacy Studio carousel');
  });
});
