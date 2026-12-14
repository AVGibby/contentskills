'use client';

import type { BrandSummary, ProjectSummary } from '@contentskills/api-schema';
import { ActionIcon, Button, Card, Code, Group, Menu, Modal, SimpleGrid, Skeleton, Stack, Switch, Text, Textarea, TextInput, Title } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { LoadError } from '@/components/query-state';
import { api, unwrap } from '@/lib/api';
import { brandKeys, brandsQuery } from '@/lib/queries/brand';
import { projectsQuery } from '@/lib/queries/projects';

const ACCENT_PRESETS = ['#F29356', '#38BDF8', '#A855F7', '#10B981', '#F43F5E', '#EAB308'];

const toSlug = (raw: string) =>
  raw
    .toLowerCase()
    .replace(/^@/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

const deleteConfirmationPhrase = (brand: BrandSummary) => {
  const handleName = (brand.handle || brand.slug).trim().replace(/^@+/, '') || brand.slug;
  return `delete@${handleName}`;
};

interface BrandAttention {
  needsApproval: ProjectSummary[];
  failed: ProjectSummary[];
  openNotes: ProjectSummary[];
  readyToWatch: ProjectSummary[];
  rendering: ProjectSummary[];
  hasAttention: boolean;
}

const EMPTY_ATTENTION: BrandAttention = {
  needsApproval: [],
  failed: [],
  openNotes: [],
  readyToWatch: [],
  rendering: [],
  hasAttention: false,
};

/** Groups active (non-archived) projects by brand slug into actionable priority buckets matching videoState(), excluding projects already delivered in Brand Studio or covered by native per-brand auto-approve. */
function summarizeBrandAttention(
  projects: ProjectSummary[] | undefined,
  deliveredByBrand: Map<string, Set<string>>,
  autoApproveBrands: Set<string>,
): Map<string, BrandAttention> {
  const map = new Map<string, BrandAttention>();
  if (!projects) return map;
  for (const project of projects) {
    if (project.archivedAt || !project.brand?.slug) continue;
    const slug = project.brand.slug;
    const delivered = deliveredByBrand.get(slug)?.has(project.name) ?? false;
    const autoApprove = autoApproveBrands.has(slug);
    let entry = map.get(slug);
    if (!entry) {
      entry = { needsApproval: [], failed: [], openNotes: [], readyToWatch: [], rendering: [], hasAttention: false };
      map.set(slug, entry);
    }
    const { working, failed, openNotes } = project.activity;
    if (working) {
      entry.rendering.push(project);
      entry.hasAttention = true;
    } else if (openNotes > 0 && !project.finishedAt) {
      entry.openNotes.push(project);
      entry.hasAttention = true;
    } else if (delivered || project.finishedAt) {
      // Already delivered in Brand Studio (Video ✓ / slides / Scheduled / Rendered & Ready) or marked Finished.
    } else if (failed) {
      entry.failed.push(project);
      entry.hasAttention = true;
    } else if (project.madeAt) {
      entry.readyToWatch.push(project);
      entry.hasAttention = true;
    } else if (!autoApprove && project.approval.state !== 'approved' && project.title) {
      entry.needsApproval.push(project);
      entry.hasAttention = true;
    }
  }
  return map;
}

const titlesTip = (items: ProjectSummary[]) => items.slice(0, 4).map((p) => p.title ?? p.name).join(' · ');

function BrandCard({
  brand,
  attention,
  onSetPrimary,
  settingPrimary,
  onToggleAutoApprove,
  togglingAutoApprove,
  onDelete,
}: {
  brand: BrandSummary;
  attention: BrandAttention;
  onSetPrimary: (slug: string) => void;
  settingPrimary: boolean;
  onToggleAutoApprove: (brand: BrandSummary, next: boolean) => void;
  togglingAutoApprove: boolean;
  onDelete: (slug: string) => void;
}) {
  const initials = brand.displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'B';

  return (
    <Card padding="lg" style={{ display: 'flex', flexDirection: 'column', gap: 14, position: 'relative' }}>
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
          {brand.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={brand.avatar} alt="" style={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover', flex: 'none', border: '1px solid var(--cs-line)' }} />
          ) : (
            <div
              aria-hidden
              style={{
                width: 44,
                height: 44,
                borderRadius: '50%',
                flex: 'none',
                display: 'grid',
                placeItems: 'center',
                fontWeight: 800,
                fontSize: 15,
                color: 'var(--cs-page)',
                background: brand.accent,
              }}
            >
              {initials}
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <Group gap={6} wrap="nowrap">
              <Text fw={750} size="md" truncate>
                {brand.displayName}
              </Text>
              {brand.isDefault && (
                <span className="cs-pill" data-tone="ok">
                  Primary
                </span>
              )}
              {brand.autoApprove && (
                <span className="cs-pill" data-tone="run" title="This brand’s agent can approve storyboards and mark videos finished autonomously">
                  Auto-approve
                </span>
              )}
            </Group>
            <Text size="xs" c="dimmed" truncate>
              {brand.handle || `@${brand.slug}`}
            </Text>
          </div>
        </Group>

        <Group gap={6} align="center" wrap="nowrap" style={{ flex: 'none' }}>
          {attention.rendering.length > 0 && (
            <Link
              href="/queue"
              aria-label={`${attention.rendering.length} video${attention.rendering.length === 1 ? '' : 's'} actively being worked on`}
              title={`Actively working on: ${titlesTip(attention.rendering)}`}
              style={{ display: 'inline-flex', alignItems: 'center', padding: 4 }}
            >
              <span className="cs-card-spin" role="status" />
            </Link>
          )}
          {!brand.isDefault && (
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" aria-label={`Options for ${brand.displayName}`}>
                  ⋯
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item disabled={settingPrimary} onClick={() => onSetPrimary(brand.slug)}>
                  Set as primary
                </Menu.Item>
                <Menu.Item color="red" onClick={() => onDelete(brand.slug)}>
                  Delete brand
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          )}
        </Group>
      </Group>

      {attention.hasAttention && (
        <Group gap={6} wrap="wrap">
          {attention.needsApproval.length > 0 && (
            <Link
              href={`/projects/${attention.needsApproval[0]!.name}?tab=storyboard`}
              className="cs-pill"
              data-tone="todo"
              title={`Open next video needing approval: ${titlesTip(attention.needsApproval)}`}
              style={{ textDecoration: 'none' }}
            >
              {attention.needsApproval.length} {attention.needsApproval.length === 1 ? 'needs approval' : 'need approval'}
            </Link>
          )}
          {attention.failed.length > 0 && (
            <Link
              href={`/projects/${attention.failed[0]!.name}?tab=details`}
              className="cs-pill"
              data-tone="fail"
              title={`Open failed render: ${titlesTip(attention.failed)}`}
              style={{ textDecoration: 'none' }}
            >
              {attention.failed.length} failed
            </Link>
          )}
          {attention.openNotes.length > 0 && (
            <Link
              href={`/projects/${attention.openNotes[0]!.name}?tab=review`}
              className="cs-pill"
              data-tone="todo"
              title={`Open video with notes: ${titlesTip(attention.openNotes)}`}
              style={{ textDecoration: 'none' }}
            >
              {attention.openNotes.length} {attention.openNotes.length === 1 ? 'has open notes' : 'have open notes'}
            </Link>
          )}
          {attention.readyToWatch.length > 0 && (
            <Link
              href={`/projects/${attention.readyToWatch[0]!.name}?tab=review`}
              className="cs-pill"
              data-tone="ok"
              title={`Watch rendered video: ${titlesTip(attention.readyToWatch)}`}
              style={{ textDecoration: 'none' }}
            >
              {attention.readyToWatch.length} ready to watch
            </Link>
          )}
          {attention.rendering.length > 0 && (
            <Link
              href="/queue"
              className="cs-pill"
              data-tone="run"
              title={`View in render queue: ${titlesTip(attention.rendering)}`}
              style={{ textDecoration: 'none' }}
            >
              <i className="cs-spin" aria-hidden />
              {attention.rendering.length} rendering
            </Link>
          )}
        </Group>
      )}

      <Text size="sm" c="dimmed" lineClamp={2} style={{ minHeight: 40 }}>
        {brand.description || 'Separate weekly schedule, carousel styles, and video styles.'}
      </Text>

      <Group gap="xs" wrap="wrap">
        <span className="cs-pill" data-tone={brand.postCount > 0 ? 'ok' : 'plain'}>
          {brand.postCount} {brand.postCount === 1 ? 'post' : 'posts'}
        </span>
        <span className="cs-pill" data-tone="plain">
          {brand.weekCount} {brand.weekCount === 1 ? 'week' : 'weeks'}
        </span>
        {brand.latestWeekLabel && (
          <Text size="xs" c="dimmed">
            Latest: {brand.latestWeekLabel}
          </Text>
        )}
      </Group>

      <Group justify="space-between" align="center" mt="auto" pt={6} style={{ borderTop: '1px solid var(--cs-line)' }}>
        <Switch
          size="xs"
          label="Auto-approve"
          checked={brand.autoApprove}
          disabled={togglingAutoApprove}
          onChange={(event) => onToggleAutoApprove(brand, event.currentTarget.checked)}
          title={
            brand.autoApprove
              ? 'Agent can approve storyboards and mark videos finished for this brand'
              : 'Require your manual approval in the web app (default)'
          }
        />
        <Button component={Link} href={`/studio/${brand.slug}`} size="compact-sm" variant="default">
          Open studio →
        </Button>
      </Group>
    </Card>
  );
}

/** Directory page listing every Brand Studio, with one-click creation for new brands. */
export function BrandsList() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const list = useQuery(brandsQuery);
  const projects = useQuery({ ...projectsQuery, refetchInterval: 8000 });
  const [opened, { open, close }] = useDisclosure(false);

  const [displayName, setDisplayName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [handle, setHandle] = useState('');
  const [description, setDescription] = useState('');
  const [accent, setAccent] = useState(ACCENT_PRESETS[1]!);
  const [deleteTarget, setDeleteTarget] = useState<BrandSummary | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [autoApproveConfirm, setAutoApproveConfirm] = useState<BrandSummary | null>(null);

  const closeDeleteModal = () => {
    setDeleteTarget(null);
    setDeleteConfirmText('');
  };

  const resetForm = () => {
    setDisplayName('');
    setSlug('');
    setSlugEdited(false);
    setHandle('');
    setDescription('');
    setAccent(ACCENT_PRESETS[1]!);
  };

  const create = useMutation({
    mutationFn: () =>
      unwrap(
        api.brand.createBrand({
          body: {
            slug: slug.trim(),
            displayName: displayName.trim(),
            handle: handle.trim() || undefined,
            description: description.trim() || undefined,
            accent,
          },
        }),
      ),
    onSuccess: async (created) => {
      notifications.show({ message: `Created ${created.displayName} Brand Studio.` });
      await queryClient.invalidateQueries({ queryKey: brandKeys.list });
      resetForm();
      close();
      router.push(`/studio/${created.slug}`);
    },
    onError: (error) => notifications.show({ color: 'red', message: error.message }),
  });

  const setPrimary = useMutation({
    mutationFn: (brandSlug: string) => unwrap(api.brand.setPrimaryBrand({ params: { slug: brandSlug } })),
    onSuccess: async (updated) => {
      notifications.show({ message: `${updated.displayName} is now your primary Brand Studio.` });
      await queryClient.invalidateQueries({ queryKey: brandKeys.list });
      await queryClient.invalidateQueries({ queryKey: ['brand', 'studio'] });
    },
    onError: (error) => notifications.show({ color: 'red', message: error.message }),
  });

  const remove = useMutation({
    mutationFn: (brandSlug: string) => unwrap(api.brand.deleteBrand({ params: { slug: brandSlug } })),
    onSuccess: async () => {
      notifications.show({ message: 'Brand Studio deleted.' });
      closeDeleteModal();
      await queryClient.invalidateQueries({ queryKey: brandKeys.list });
    },
    onError: (error) => notifications.show({ color: 'red', message: error.message }),
  });

  const setAutoApprove = useMutation({
    mutationFn: ({ slug: brandSlug, enabled }: { slug: string; enabled: boolean }) =>
      unwrap(api.brand.setAutoApprove({ params: { slug: brandSlug }, body: { enabled } })),
    onSuccess: async (updated) => {
      setAutoApproveConfirm(null);
      notifications.show({
        message: updated.autoApprove
          ? `Auto-approve enabled for ${updated.displayName}. Its agent can now approve storyboards and mark videos finished.`
          : `Auto-approve disabled for ${updated.displayName}. Manual approval is required again.`,
      });
      await queryClient.invalidateQueries({ queryKey: brandKeys.list });
      await queryClient.invalidateQueries({ queryKey: brandKeys.studio(updated.slug) });
    },
    onError: (error) => notifications.show({ color: 'red', message: error.message }),
  });

  const deliveredByBrand = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const brand of list.data?.brands ?? []) {
      map.set(brand.slug, new Set(brand.deliveredProjects));
    }
    return map;
  }, [list.data?.brands]);
  const autoApproveBrands = useMemo(
    () => new Set((list.data?.brands ?? []).filter((brand) => brand.autoApprove).map((brand) => brand.slug)),
    [list.data?.brands],
  );
  const attentionByBrand = useMemo(
    () => summarizeBrandAttention(projects.data, deliveredByBrand, autoApproveBrands),
    [projects.data, deliveredByBrand, autoApproveBrands],
  );
  const brands = useMemo(() => {
    const raw = list.data?.brands ?? [];
    return raw
      .map((brand, index) => ({ brand, index, att: attentionByBrand.get(brand.slug) ?? EMPTY_ATTENTION }))
      .sort((a, b) => {
        const diff =
          b.att.needsApproval.length - a.att.needsApproval.length ||
          b.att.failed.length - a.att.failed.length ||
          b.att.openNotes.length - a.att.openNotes.length ||
          b.att.readyToWatch.length - a.att.readyToWatch.length ||
          b.att.rendering.length - a.att.rendering.length;
        return diff !== 0 ? diff : a.index - b.index;
      })
      .map((entry) => entry.brand);
  }, [list.data?.brands, attentionByBrand]);
  const totalNeedsApproval = useMemo(
    () => [...attentionByBrand.values()].reduce((sum, entry) => sum + entry.needsApproval.length, 0),
    [attentionByBrand],
  );
  const expectedDeleteText = deleteTarget ? deleteConfirmationPhrase(deleteTarget) : '';
  const deleteMatches = Boolean(deleteTarget) && deleteConfirmText.trim() === expectedDeleteText;

  return (
    <Stack gap="lg">
      <Group justify="space-between" align="flex-start">
        <div>
          <Group gap="xs" align="center">
            <Title order={1}>Brand Studios</Title>
            {list.data && <span className="cs-count">{brands.length}</span>}
            {totalNeedsApproval > 0 && (
              <span className="cs-pill" data-tone="todo">
                {totalNeedsApproval} {totalNeedsApproval === 1 ? 'needs approval' : 'need approval'}
              </span>
            )}
          </Group>
          <Text c="dimmed" mt={4}>
            Keep each brand’s weekly schedule, carousel styles, and video styles in its own studio.
          </Text>
        </div>
        <Group gap="xs">
          <Button
            variant="default"
            loading={list.isRefetching || projects.isRefetching}
            onClick={() => {
              void list.refetch();
              void projects.refetch();
            }}
          >
            Refresh
          </Button>
          <Button onClick={open}>New brand</Button>
        </Group>
      </Group>

      {list.isPending ? (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
          <Skeleton h={210} radius="md" />
          <Skeleton h={210} radius="md" />
        </SimpleGrid>
      ) : list.isError ? (
        <LoadError title="Could not load your Brand Studios" error={list.error} onRetry={() => list.refetch()} />
      ) : brands.length === 0 ? (
        <Card maw={560}>
          <Stack gap="xs" align="flex-start">
            <Text fw={700}>No brands yet</Text>
            <Text size="sm" c="dimmed">
              Create your first Brand Studio to organize a brand’s weekly content schedule, carousels, and videos.
            </Text>
            <Button onClick={open}>New brand</Button>
          </Stack>
        </Card>
      ) : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }}>
          {brands.map((brand) => (
            <BrandCard
              key={brand.slug}
              brand={brand}
              attention={attentionByBrand.get(brand.slug) ?? EMPTY_ATTENTION}
              onSetPrimary={(brandSlug) => setPrimary.mutate(brandSlug)}
              settingPrimary={setPrimary.isPending && setPrimary.variables === brand.slug}
              onToggleAutoApprove={(target, next) => {
                if (next) setAutoApproveConfirm(target);
                else setAutoApprove.mutate({ slug: target.slug, enabled: false });
              }}
              togglingAutoApprove={setAutoApprove.isPending && setAutoApprove.variables?.slug === brand.slug}
              onDelete={() => {
                setDeleteTarget(brand);
                setDeleteConfirmText('');
              }}
            />
          ))}
        </SimpleGrid>
      )}

      <Modal opened={opened} onClose={close} title="New Brand Studio" centered>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate();
          }}
        >
          <Stack gap="sm">
            <TextInput
              label="Brand name"
              placeholder="Acme Studio"
              required
              value={displayName}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setDisplayName(value);
                if (!slugEdited) setSlug(toSlug(value));
              }}
            />
            <TextInput
              label="Page address slug"
              description="Lowercase letters, numbers, and hyphens only."
              placeholder="acme-studio"
              required
              value={slug}
              onChange={(event) => {
                setSlugEdited(true);
                setSlug(toSlug(event.currentTarget.value));
              }}
            />
            <TextInput label="Primary handle" placeholder="@acmestudio" value={handle} onChange={(event) => setHandle(event.currentTarget.value)} />
            <Textarea label="Short description" placeholder="Short-form videos, carousels, and weekly content across YouTube, TikTok, and Instagram." autosize minRows={2} value={description} onChange={(event) => setDescription(event.currentTarget.value)} />
            <div>
              <Text size="sm" fw={500} mb={6}>
                Brand colour
              </Text>
              <Group gap="xs">
                {ACCENT_PRESETS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Choose accent ${color}`}
                    onClick={() => setAccent(color)}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: '50%',
                      background: color,
                      border: accent === color ? '3px solid var(--cs-ink)' : '1px solid var(--cs-line)',
                      cursor: 'pointer',
                    }}
                  />
                ))}
              </Group>
            </div>
            <Group justify="flex-end" mt="xs">
              <Button variant="default" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" loading={create.isPending} disabled={!displayName.trim() || !slug.trim()}>
                Create studio
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>

      <Modal
        opened={Boolean(autoApproveConfirm)}
        onClose={() => setAutoApproveConfirm(null)}
        title={autoApproveConfirm ? `Enable auto-approve for ${autoApproveConfirm.displayName}?` : 'Enable auto-approve'}
        centered
      >
        {autoApproveConfirm && (
          <Stack gap="sm">
            <Text size="sm" c="dimmed">
              Videos for <strong>{autoApproveConfirm.displayName}</strong> that pass its quality checks will be approved automatically by the system as soon as rendering finishes (no manual “needs approval” flag). Any video that fails its checks stays unapproved and flagged.
            </Text>
            <Text size="sm" c="dimmed">
              Approval never triggers posting. Only <strong>{autoApproveConfirm.displayName}</strong> is affected — all other brands remain strictly human-approved. You can turn this off at any time.
            </Text>
            <Group justify="flex-end" mt="xs">
              <Button variant="default" onClick={() => setAutoApproveConfirm(null)} disabled={setAutoApprove.isPending}>
                Cancel
              </Button>
              <Button
                loading={setAutoApprove.isPending}
                onClick={() => setAutoApprove.mutate({ slug: autoApproveConfirm.slug, enabled: true })}
              >
                Enable auto-approve
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>

      <Modal
        opened={Boolean(deleteTarget)}
        onClose={closeDeleteModal}
        title={deleteTarget ? `Delete ${deleteTarget.displayName}` : 'Delete Brand Studio'}
        centered
      >
        {deleteTarget && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!deleteMatches || remove.isPending) return;
              remove.mutate(deleteTarget.slug);
            }}
          >
            <Stack gap="sm">
              <Text size="sm" c="dimmed">
                This permanently deletes <strong>{deleteTarget.displayName}</strong> and all of its scheduled posts, slides, styles, and files. This cannot be undone.
              </Text>
              <Text size="sm">
                Confirm by typing <Code>{expectedDeleteText}</Code>
              </Text>
              <TextInput
                aria-label={`Confirm by typing ${expectedDeleteText}`}
                placeholder={expectedDeleteText}
                value={deleteConfirmText}
                onChange={(event) => setDeleteConfirmText(event.currentTarget.value)}
                autoComplete="off"
                data-autofocus
              />
              <Group justify="flex-end" mt="xs">
                <Button variant="default" onClick={closeDeleteModal} disabled={remove.isPending}>
                  Cancel
                </Button>
                <Button type="submit" color="red" loading={remove.isPending} disabled={!deleteMatches}>
                  Delete brand
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>
    </Stack>
  );
}
