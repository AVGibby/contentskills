'use client';

import type { JobKind, QueueJob, RenderQueueState } from '@contentskills/api-schema';
import { ActionIcon, Anchor, Button, Card, Group, Menu, Modal, SegmentedControl, Skeleton, Stack, Text, Title, Tooltip } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BrandAvatar } from '@/components/brand-avatar';
import { LoadError } from '@/components/query-state';
import { api, unwrap } from '@/lib/api';
import { queueKeys, queueQuery } from '@/lib/queries/queue';
import { ago } from '@/lib/video-state';

const KIND_LABELS: Record<JobKind, string> = {
  make: 'Make video',
  lean: 'Quick draft',
  combine: 'Combine video',
  stills: 'Storyboard stills',
  sketch: 'Storyboard sheet',
  frames: 'Scene frames',
  footage: 'Prepare footage',
  cut: 'Clean up take',
  patch: 'Re-make section',
  preview: 'Section preview',
  trim: 'Trim video',
  undo: 'Undo change',
  voice: 'Narration',
  transcribe: 'Transcribe',
  qa: 'Quality check',
  pace: 'Measure pacing',
  style: 'Measure reel style',
  clip: 'Capture page',
  template: 'Template build',
  trial: 'Theme trial',
  example: 'Load example',
  carousel: 'Render carousel',
};

const formatDuration = (fromIso: string | null, toIso?: string | null) => {
  if (!fromIso) return '';
  const start = Date.parse(fromIso);
  const end = toIso ? Date.parse(toIso) : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end)) return '';
  const secs = Math.max(0, Math.floor((end - start) / 1000));
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return rem ? `${mins}m ${rem}s` : `${mins}m`;
};

function jobTargetHref(job: QueueJob) {
  if (job.project) return `/projects/${job.project}`;
  if (job.brand) return `/studio/${job.brand.slug}`;
  return '/studio';
}

export function QueueView() {
  const queryClient = useQueryClient();
  const queue = useQuery(queueQuery);
  const data = queue.data;

  // Concurrency dial state: Select -> Apply -> Confirm.
  const [selectedConcurrent, setSelectedConcurrent] = useState<string>('1');
  const [confirmConcurrent, setConfirmConcurrent] = useState<number | null>(null);
  const [confirmStopJob, setConfirmStopJob] = useState<QueueJob | null>(null);
  const [confirmPauseStop, setConfirmPauseStop] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [, setTick] = useState(0);

  // Sync dial to server value when it loads or changes externally.
  useEffect(() => {
    if (data) setSelectedConcurrent(String(data.maxConcurrent));
  }, [data?.maxConcurrent]);

  // Keep elapsed timers fresh every 5s while anything is active or waiting.
  const hasLive = Boolean((data?.running.length ?? 0) > 0 || (data?.queued.length ?? 0) > 0 || (data?.lock?.busy ?? false));
  useEffect(() => {
    if (!hasLive) return;
    const timer = setInterval(() => setTick((t) => t + 1), 5000);
    return () => clearInterval(timer);
  }, [hasLive]);

  const reorder = useMutation({
    mutationFn: (ids: string[]) => unwrap(api.jobs.reorder({ body: { ids } })),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: queueKeys.all });
      const previous = queryClient.getQueryData<RenderQueueState>(queueKeys.all);
      if (previous) {
        const byId = new Map(previous.queued.map((job) => [job.id, job]));
        const reordered = ids.map((id) => byId.get(id)).filter((job): job is QueueJob => Boolean(job));
        const rest = previous.queued.filter((job) => !ids.includes(job.id));
        queryClient.setQueryData<RenderQueueState>(queueKeys.all, { ...previous, queued: [...reordered, ...rest] });
      }
      return { previous };
    },
    onSuccess: (next) => {
      queryClient.setQueryData(queueKeys.all, next);
    },
    onError: (error, _ids, context) => {
      if (context?.previous) queryClient.setQueryData(queueKeys.all, context.previous);
      notifications.show({ color: 'red', message: error.message });
    },
  });

  const cancel = useMutation({
    mutationFn: (jobId: string) => unwrap(api.jobs.cancel({ params: { id: jobId } })),
    onSuccess: async (cancelled) => {
      setConfirmStopJob(null);
      notifications.show({ message: `Cancelled "${cancelled.projectTitle}".` });
      await queryClient.invalidateQueries({ queryKey: queueKeys.all });
    },
    onError: (error) => {
      setConfirmStopJob(null);
      notifications.show({ color: 'red', message: error.message });
    },
  });

  const updateSettings = useMutation({
    mutationFn: (maxConcurrent: number) => unwrap(api.jobs.updateSettings({ body: { maxConcurrent } })),
    onSuccess: async ({ maxConcurrent }) => {
      setConfirmConcurrent(null);
      setSelectedConcurrent(String(maxConcurrent));
      notifications.show({ message: `Allowable concurrent renders set to ${maxConcurrent}.` });
      await queryClient.invalidateQueries({ queryKey: queueKeys.all });
    },
    onError: (error) => {
      setConfirmConcurrent(null);
      notifications.show({ color: 'red', message: error.message });
    },
  });

  const pauseQueue = useMutation({
    mutationFn: (mode: 'after_current' | 'stop_current') => unwrap(api.jobs.pause({ body: { mode } })),
    onSuccess: (next, mode) => {
      setConfirmPauseStop(false);
      queryClient.setQueryData(queueKeys.all, next);
      notifications.show({
        message:
          mode === 'stop_current'
            ? 'Render queue paused and active render stopped. Queued jobs are held in order.'
            : next.running.length > 0
              ? 'Queue will pause after the current render finishes.'
              : 'Render queue paused. Queued jobs are held in order.',
      });
    },
    onError: (error) => {
      setConfirmPauseStop(false);
      notifications.show({ color: 'red', message: error.message });
    },
  });

  const resumeQueue = useMutation({
    mutationFn: () => unwrap(api.jobs.resume()),
    onSuccess: (next) => {
      queryClient.setQueryData(queueKeys.all, next);
      notifications.show({ message: 'Render queue resumed.' });
    },
    onError: (error) => {
      notifications.show({ color: 'red', message: error.message });
    },
  });

  const moveJob = (index: number, targetIndex: number) => {
    const queued = data?.queued ?? [];
    if (index < 0 || index >= queued.length || targetIndex < 0 || targetIndex >= queued.length || index === targetIndex) return;
    const ids = queued.map((job) => job.id);
    const [picked] = ids.splice(index, 1);
    ids.splice(targetIndex, 0, picked!);
    reorder.mutate(ids);
  };

  const handleDropOn = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const queued = data?.queued ?? [];
    const from = queued.findIndex((j) => j.id === dragId);
    const to = queued.findIndex((j) => j.id === targetId);
    setDragId(null);
    setDragOverId(null);
    if (from >= 0 && to >= 0) moveJob(from, to);
  };

  const externalHolders = data?.lock?.holders.filter((h) => h.external) ?? [];
  const externalWaiters = data?.lock?.waiters.filter((w) => w.external) ?? [];
  const currentMax = data?.maxConcurrent ?? 1;
  const chosenMax = Number(selectedConcurrent) || 1;
  const concurrencyDirty = Boolean(data?.canAdjustConcurrency) && chosenMax !== currentMax;
  const totalActive = (data?.running.length ?? 0) + externalHolders.length;
  const totalWaiting = (data?.queued.length ?? 0) + externalWaiters.length;

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <div>
          <Group gap="xs" align="center">
            <Title order={1}>Render queue</Title>
            {data && (
              <span className="cs-pill" data-tone={totalActive > 0 ? 'warn' : 'ok'}>
                {totalActive}/{currentMax} {currentMax === 1 ? 'slot' : 'slots'} active
              </span>
            )}
            {data?.paused && (
              <span className="cs-pill" data-tone="todo">
                {data.running.length > 0 ? 'Pausing after current' : 'Paused'}
              </span>
            )}
            {totalWaiting > 0 && <span className="cs-count">{totalWaiting} waiting</span>}
          </Group>
          <Text c="dimmed" mt={4}>
            See what is rendering now, rearrange what runs next, pause or cancel jobs, and adjust how many renders may run at once.
          </Text>
        </div>
        <Group gap="xs">
          {data?.canAdjustConcurrency &&
            (data.paused ? (
              <Button loading={resumeQueue.isPending} onClick={() => resumeQueue.mutate()}>
                Resume queue
              </Button>
            ) : data.running.length > 0 ? (
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <Button variant="default" loading={pauseQueue.isPending}>
                    Pause ▾
                  </Button>
                </Menu.Target>
                <Menu.Dropdown>
                  <Menu.Item onClick={() => pauseQueue.mutate('after_current')}>
                    Pause after current job
                  </Menu.Item>
                  <Menu.Item color="red" onClick={() => setConfirmPauseStop(true)}>
                    Pause &amp; stop current job
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            ) : (
              <Button variant="default" loading={pauseQueue.isPending} onClick={() => pauseQueue.mutate('after_current')}>
                Pause queue
              </Button>
            ))}
          <Button variant="default" loading={queue.isRefetching} onClick={() => void queue.refetch()}>
            Refresh
          </Button>
        </Group>
      </Group>

      {data?.paused && (
        <Card padding="md" style={{ borderColor: 'var(--cs-accent)' }}>
          <Group justify="space-between" align="center" wrap="wrap" gap="sm">
            <div>
              <Text fw={700} size="sm">
                {data.running.length > 0 ? 'Pausing after the current render finishes' : 'Render queue is paused'}
              </Text>
              <Text size="xs" c="dimmed" mt={2}>
                {data.running.length > 0
                  ? 'The active render will finish normally, and all queued jobs will stay held in order until you resume.'
                  : 'All queued jobs are held in their current order. Click Resume queue whenever you are ready to continue.'}
              </Text>
            </div>
            <Group gap="xs">
              {data.running.length > 0 && (
                <Button size="xs" variant="light" color="red" loading={pauseQueue.isPending} onClick={() => setConfirmPauseStop(true)}>
                  Stop current job now
                </Button>
              )}
              <Button size="xs" loading={resumeQueue.isPending} onClick={() => resumeQueue.mutate()}>
                Resume queue
              </Button>
            </Group>
          </Group>
        </Card>
      )}

      {/* Concurrency dial: Select -> Apply -> Confirm */}
      {data?.canAdjustConcurrency && (
        <Card padding="md">
          <Group justify="space-between" align="center" wrap="wrap" gap="md">
            <div>
              <Text fw={700} size="sm">
                Allowable concurrent renders
              </Text>
              <Text size="xs" c="dimmed" mt={2}>
                Default is 1 so heavy Chrome, Python, and FFmpeg renders don’t compete for memory. Select a number, click Apply, then Confirm.
              </Text>
            </div>
            <Group gap="sm" align="center" wrap="nowrap">
              <SegmentedControl
                aria-label="Allowable concurrent renders"
                value={selectedConcurrent}
                onChange={setSelectedConcurrent}
                data={[
                  { label: '1', value: '1' },
                  { label: '2', value: '2' },
                  { label: '3', value: '3' },
                  { label: '4', value: '4' },
                ]}
              />
              <Button
                size="sm"
                variant={concurrencyDirty ? 'filled' : 'default'}
                disabled={!concurrencyDirty || updateSettings.isPending}
                onClick={() => setConfirmConcurrent(chosenMax)}
              >
                Apply
              </Button>
            </Group>
          </Group>
        </Card>
      )}

      {queue.isPending ? (
        <Stack gap="sm">
          <Skeleton h={96} radius="md" />
          <Skeleton h={140} radius="md" />
        </Stack>
      ) : queue.isError ? (
        <LoadError title="Could not load the render queue" error={queue.error} onRetry={() => queue.refetch()} />
      ) : !data ? null : (
        <>
          {/* Running now */}
          <Stack gap="xs">
            <Group gap="xs" align="center">
              <Title order={2} fz={16}>
                Running now
              </Title>
              {totalActive > 0 && <span className="cs-count">{totalActive}</span>}
            </Group>

            {totalActive === 0 ? (
              <Card padding="md">
                <Text size="sm" c="dimmed">
                  Nothing is rendering right now — the queue is free.
                </Text>
              </Card>
            ) : (
              <Stack gap="xs">
                {data.running.map((job) => (
                  <Card key={job.id} padding="md">
                    <Group justify="space-between" align="center" wrap="nowrap" gap="md">
                      <Group gap="sm" wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
                        {job.brand && <BrandAvatar brand={job.brand} size={32} link />}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Group gap="xs" wrap="wrap">
                            <Anchor component={Link} href={jobTargetHref(job)} fw={700} size="sm" truncate>
                              {job.projectTitle}
                            </Anchor>
                            <span className="cs-pill" data-tone="warn">
                              {KIND_LABELS[job.kind] ?? job.kind}
                              {job.section ? ` · ${job.section}` : ''}
                            </span>
                            <Text size="xs" c="dimmed">
                              running {formatDuration(job.startedAt ?? job.createdAt)}
                            </Text>
                          </Group>
                          <Text size="xs" c="dimmed" mt={2} truncate>
                            {job.step || 'Working…'}
                          </Text>
                        </div>
                      </Group>
                      <Button
                        size="compact-sm"
                        variant="light"
                        color="red"
                        loading={cancel.isPending && cancel.variables === job.id}
                        onClick={() => setConfirmStopJob(job)}
                      >
                        Stop render
                      </Button>
                    </Group>
                  </Card>
                ))}

                {externalHolders.map((holder) => (
                  <Card key={`ext-${holder.slot}-${holder.pid}`} padding="md">
                    <Group justify="space-between" align="center" wrap="nowrap" gap="md">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <Group gap="xs" wrap="wrap">
                          <Text fw={700} size="sm">
                            {holder.project || 'External script'}
                          </Text>
                          <span className="cs-pill" data-tone="warn">
                            External · slot {holder.slot} · pid {holder.pid}
                          </span>
                          <Text size="xs" c="dimmed">
                            running {formatDuration(holder.started)}
                          </Text>
                        </Group>
                        <Text size="xs" c="dimmed" mt={2} truncate>
                          {holder.command}
                        </Text>
                      </div>
                    </Group>
                  </Card>
                ))}
              </Stack>
            )}
          </Stack>

          {/* Up next (rearrangeable) */}
          <Stack gap="xs">
            <Group justify="space-between" align="center">
              <Group gap="xs" align="center">
                <Title order={2} fz={16}>
                  Up next
                </Title>
                {data.queued.length > 0 && <span className="cs-count">{data.queued.length}</span>}
              </Group>
              {data.queued.length > 1 && (
                <Text size="xs" c="dimmed">
                  Drag rows or use arrows to choose which renders next.
                </Text>
              )}
            </Group>

            {data.queued.length === 0 ? (
              <Card padding="md">
                <Text size="sm" c="dimmed">
                  No jobs waiting in line.
                </Text>
              </Card>
            ) : (
              <Stack gap="xs">
                {data.queued.map((job, index) => (
                  <Card
                    key={job.id}
                    padding="sm"
                    draggable={data.queued.length > 1}
                    onDragStart={() => setDragId(job.id)}
                    onDragOver={(event) => {
                      event.preventDefault();
                      if (dragOverId !== job.id) setDragOverId(job.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverId === job.id) setDragOverId(null);
                    }}
                    onDrop={(event) => {
                      event.preventDefault();
                      handleDropOn(job.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setDragOverId(null);
                    }}
                    style={{
                      opacity: dragId === job.id ? 0.55 : 1,
                      outline: dragOverId === job.id && dragId !== job.id ? '2px solid var(--cs-ink)' : undefined,
                      cursor: data.queued.length > 1 ? 'grab' : undefined,
                    }}
                  >
                    <Group justify="space-between" align="center" wrap="nowrap" gap="sm">
                      <Group gap="sm" wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
                        <Text
                          size="xs"
                          fw={700}
                          c="dimmed"
                          aria-label={`Position ${index + 1}`}
                          style={{ width: 26, textAlign: 'center', flex: 'none', userSelect: 'none' }}
                        >
                          #{index + 1}
                        </Text>
                        {job.brand && <BrandAvatar brand={job.brand} size={28} link />}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Group gap="xs" wrap="wrap">
                            <Anchor component={Link} href={jobTargetHref(job)} fw={700} size="sm" truncate>
                              {job.projectTitle}
                            </Anchor>
                            <span className="cs-pill" data-tone="plain">
                              {KIND_LABELS[job.kind] ?? job.kind}
                              {job.section ? ` · ${job.section}` : ''}
                            </span>
                            <Text size="xs" c="dimmed">
                              queued {ago(job.createdAt)}
                            </Text>
                          </Group>
                          {job.step && (
                            <Text size="xs" c="dimmed" mt={2} truncate>
                              {job.step}
                            </Text>
                          )}
                        </div>
                      </Group>

                      <Group gap={4} wrap="nowrap" style={{ flex: 'none' }}>
                        {data.queued.length > 1 && (
                          <>
                            <Tooltip label="Move to top">
                              <ActionIcon
                                variant="default"
                                size="sm"
                                aria-label={`Move ${job.projectTitle} to top`}
                                disabled={index === 0 || reorder.isPending}
                                onClick={() => moveJob(index, 0)}
                              >
                                ⤒
                              </ActionIcon>
                            </Tooltip>
                            <Tooltip label="Move up">
                              <ActionIcon
                                variant="default"
                                size="sm"
                                aria-label={`Move ${job.projectTitle} up`}
                                disabled={index === 0 || reorder.isPending}
                                onClick={() => moveJob(index, index - 1)}
                              >
                                ↑
                              </ActionIcon>
                            </Tooltip>
                            <Tooltip label="Move down">
                              <ActionIcon
                                variant="default"
                                size="sm"
                                aria-label={`Move ${job.projectTitle} down`}
                                disabled={index === data.queued.length - 1 || reorder.isPending}
                                onClick={() => moveJob(index, index + 1)}
                              >
                                ↓
                              </ActionIcon>
                            </Tooltip>
                          </>
                        )}
                        <Button
                          size="compact-xs"
                          variant="subtle"
                          color="red"
                          loading={cancel.isPending && cancel.variables === job.id}
                          onClick={() => cancel.mutate(job.id)}
                        >
                          Cancel
                        </Button>
                      </Group>
                    </Group>
                  </Card>
                ))}
              </Stack>
            )}

            {externalWaiters.length > 0 && (
              <Card padding="sm" mt={4}>
                <Stack gap={6}>
                  <Text size="xs" fw={700} c="dimmed">
                    External scripts waiting on the machine lock ({externalWaiters.length})
                  </Text>
                  {externalWaiters.map((w) => (
                    <Group key={`w-${w.pid}-${w.queuedAt}`} justify="space-between" wrap="nowrap" gap="sm">
                      <Text size="xs" truncate>
                        <strong>{w.project || 'External script'}</strong> (pid {w.pid}) — {w.command}
                      </Text>
                      <Text size="xs" c="dimmed" style={{ flex: 'none' }}>
                        waiting {formatDuration(w.queuedAt)}
                      </Text>
                    </Group>
                  ))}
                </Stack>
              </Card>
            )}
          </Stack>

          {/* Recently finished */}
          {data.recent.length > 0 && (
            <Stack gap="xs">
              <Title order={2} fz={16}>
                Recently finished
              </Title>
              <Stack gap={6}>
                {data.recent.map((job) => (
                  <Card key={job.id} padding="sm">
                    <Group justify="space-between" align="center" wrap="nowrap" gap="sm">
                      <Group gap="sm" wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
                        {job.brand && <BrandAvatar brand={job.brand} size={24} link />}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <Group gap="xs" wrap="wrap">
                            <Anchor component={Link} href={jobTargetHref(job)} fw={650} size="sm" truncate>
                              {job.projectTitle}
                            </Anchor>
                            <span className="cs-pill" data-tone={job.status === 'succeeded' ? 'ok' : 'bad'}>
                              {job.status === 'succeeded' ? 'Done' : job.error?.startsWith('Cancelled') ? 'Cancelled' : 'Failed'}
                            </span>
                            <Text size="xs" c="dimmed">
                              {KIND_LABELS[job.kind] ?? job.kind}
                              {job.startedAt && job.finishedAt ? ` · ${formatDuration(job.startedAt, job.finishedAt)}` : ''}
                            </Text>
                          </Group>
                          {job.status === 'failed' && job.error && (
                            <Text size="xs" c="dimmed" mt={2} lineClamp={1}>
                              {job.error}
                            </Text>
                          )}
                        </div>
                      </Group>
                      <Text size="xs" c="dimmed" style={{ flex: 'none' }}>
                        {ago(job.finishedAt ?? job.createdAt)}
                      </Text>
                    </Group>
                  </Card>
                ))}
              </Stack>
            </Stack>
          )}
        </>
      )}

      {/* Confirm modal for allowable concurrent renders */}
      <Modal
        opened={confirmConcurrent !== null}
        onClose={() => setConfirmConcurrent(null)}
        title={confirmConcurrent !== null ? `Allow ${confirmConcurrent} concurrent ${confirmConcurrent === 1 ? 'render' : 'renders'}?` : ''}
        centered
      >
        {confirmConcurrent !== null && (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              {confirmConcurrent > 1
                ? `Up to ${confirmConcurrent} renders will be allowed to run at the same time on this computer. Running multiple Chrome, Python, and FFmpeg jobs together uses much more CPU, GPU, and RAM and may slow down or crash renders if the machine runs out of memory.`
                : 'Only 1 render will run at a time. Any renders currently in progress will finish normally, and queued jobs will wait in line one by one.'}
            </Text>
            <Group justify="flex-end" mt="xs">
              <Button variant="default" onClick={() => setConfirmConcurrent(null)} disabled={updateSettings.isPending}>
                Cancel
              </Button>
              <Button loading={updateSettings.isPending} onClick={() => updateSettings.mutate(confirmConcurrent)}>
                Confirm
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>

      {/* Confirm modal for pausing and stopping the active render */}
      <Modal
        opened={confirmPauseStop}
        onClose={() => setConfirmPauseStop(false)}
        title="Pause queue and stop current render?"
        centered
      >
        <Stack gap="sm">
          <Text size="sm" c="dimmed">
            This pauses the queue immediately and stops the currently running render{data && data.running.length > 1 ? 's' : ''}. Queued jobs stay in their exact order and will wait until you click <strong>Resume queue</strong>.
          </Text>
          <Text size="sm" c="dimmed">
            The stopped render will need to be started again when you’re ready (already-rendered frames remain cached).
          </Text>
          <Group justify="flex-end" mt="xs">
            <Button variant="default" onClick={() => setConfirmPauseStop(false)} disabled={pauseQueue.isPending}>
              Cancel
            </Button>
            <Button color="red" loading={pauseQueue.isPending} onClick={() => pauseQueue.mutate('stop_current')}>
              Pause &amp; stop current
            </Button>
          </Group>
        </Stack>
      </Modal>

      {/* Confirm modal for stopping a running render */}
      <Modal
        opened={confirmStopJob !== null}
        onClose={() => setConfirmStopJob(null)}
        title={confirmStopJob ? `Stop "${confirmStopJob.projectTitle}"?` : 'Stop render?'}
        centered
      >
        {confirmStopJob && (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              This stops the active <strong>{KIND_LABELS[confirmStopJob.kind] ?? confirmStopJob.kind}</strong> render immediately and frees its slot for the next job in the queue. Work in progress on this run will be discarded.
            </Text>
            <Group justify="flex-end" mt="xs">
              <Button variant="default" onClick={() => setConfirmStopJob(null)} disabled={cancel.isPending}>
                Keep running
              </Button>
              <Button color="red" loading={cancel.isPending} onClick={() => cancel.mutate(confirmStopJob.id)}>
                Stop render
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}
