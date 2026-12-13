import type { BrandSummary, ProjectBrand, StudioData } from '@contentskills/api-schema';
import { isUniqueViolation, json, type BrandsTable, type Db } from '@contentskills/db';
import type { CatalogIndex } from '@contentskills/library';
import type { ObjectStorage } from '@contentskills/storage';
import type { Selectable } from 'kysely';
import { brandStorageKey } from './brand.service';

export const MAX_BRANDS = 50;

type Post = StudioData['weeks'][number]['posts'][number];
type CarouselStyle = StudioData['carouselStyles']['custom'][number];
type VideoStyle = StudioData['videoStyles']['themes'][number];
/* Authored JSON from the workspace (a style.json): anything may be missing or the wrong shape. */
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
type Loose = Record<string, any>;

export interface CreateBrandInput {
  slug: string;
  displayName: string;
  handle?: string;
  description?: string;
  accent?: string;
  brandBrief?: string;
}

export interface UpdateBrandInput {
  displayName?: string;
  handle?: string;
  description?: string;
  accent?: string;
  brandBrief?: string;
}

export interface ProjectBrandLookup {
  byProject: Map<string, ProjectBrand>;
  brands: (ProjectBrand & { handle: string; workspaceSlug: string; autoApprove: boolean })[];
}

const escapeBrandRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const BRAND_STOP_WORDS = new Set(['and', 'the', 'of', 'for', 'a', 'an']);

/** Candidate 3+ letter acronym prefixes derived from a brand slug (e.g. `bite-sized-finance` -> `bsf`, `paws-claws-and-jaws` -> `pcaj`, `pcj`). */
function brandInitials(slug: string): string[] {
  const words = slug
    .toLowerCase()
    .split(/[-_]+/)
    .filter(Boolean);
  if (words.length < 3) return [];
  const all = words.map((w) => w[0]!).join('');
  const meaningful = words.filter((w) => !BRAND_STOP_WORDS.has(w)).map((w) => w[0]!).join('');
  const out = new Set<string>();
  if (all.length >= 3) out.add(all);
  if (meaningful.length >= 3) out.add(meaningful);
  return [...out];
}

/**
 * Resolves a ContentSkills video project to its owning Brand Studio:
 * 1. Explicit `**Project:** <slug>` link in a brand's weekly `post.md`
 * 2. Explicit `storyboard.brand` slug
 * 3. `@handle` or full brand slug word-boundary match in the project name / storyboard
 * 4. Unique 3+ letter brand-initials prefix on the project name (e.g. `bsf-ep007-hi` -> `bite-sized-finance`)
 */
export function resolveProjectBrand(
  projectName: string,
  storyboard: Record<string, unknown> | null | undefined,
  lookup: ProjectBrandLookup | null | undefined,
): ProjectBrand | null {
  if (!lookup) return null;
  const linked = lookup.byProject.get(projectName);
  if (linked) return linked;

  const sbBrand = typeof storyboard?.brand === 'string' ? storyboard.brand.trim().toLowerCase() : '';
  if (sbBrand) {
    const match = lookup.brands.find((entry) => entry.slug === sbBrand);
    if (match) return { slug: match.slug, displayName: match.displayName, accent: match.accent, avatar: match.avatar };
  }
  if (lookup.brands.length === 0) return null;

  const haystack = `${projectName}\n${JSON.stringify(storyboard ?? {})}`.toLowerCase();
  for (const entry of lookup.brands) {
    const handle = entry.handle.trim().replace(/^@+/, '').toLowerCase();
    if (handle.length >= 3 && new RegExp(`@${escapeBrandRegExp(handle)}(?:[^a-z0-9_]|$)`, 'i').test(haystack)) {
      return { slug: entry.slug, displayName: entry.displayName, accent: entry.accent, avatar: entry.avatar };
    }
    if (entry.slug.length >= 4 && new RegExp(`(?:^|[^a-z0-9])${escapeBrandRegExp(entry.slug)}(?:$|[^a-z0-9])`, 'i').test(haystack)) {
      return { slug: entry.slug, displayName: entry.displayName, accent: entry.accent, avatar: entry.avatar };
    }
  }

  // Unique initials prefix fallback (only when a project starts with `<initials>-` and exactly one brand owns that acronym).
  const firstSegment = projectName.toLowerCase().split(/[-_]/)[0] ?? '';
  if (firstSegment.length >= 3 && projectName.length > firstSegment.length) {
    const matches = lookup.brands.filter((entry) => brandInitials(entry.slug).includes(firstSegment));
    if (matches.length === 1) {
      const only = matches[0]!;
      return { slug: only.slug, displayName: only.displayName, accent: only.accent, avatar: only.avatar };
    }
  }

  return null;
}

export interface StudioService {
  listBrands(userId: string): Promise<BrandSummary[]>;
  createBrand(userId: string, input: CreateBrandInput): Promise<{ t: 'ok'; brand: BrandSummary } | { t: 'exists' } | { t: 'reserved' } | { t: 'limit_reached' }>;
  updateBrand(userId: string, slug: string, input: UpdateBrandInput): Promise<{ t: 'ok'; brand: BrandSummary } | { t: 'not_found' }>;
  setPrimaryBrand(userId: string, slug: string): Promise<{ t: 'ok'; brand: BrandSummary } | { t: 'not_found' }>;
  setAutoApprove(userId: string, slug: string, enabled: boolean): Promise<{ t: 'ok'; brand: BrandSummary } | { t: 'not_found' }>;
  deleteBrand(userId: string, slug: string): Promise<{ t: 'ok' } | { t: 'not_found' } | { t: 'is_default' }>;
  data(userId: string, brand?: string): Promise<StudioData | 'not_found'>;
  /** Makes a style the default. A video style also becomes the user's style profile for the video editor. */
  setDefault(userId: string, kind: 'carousel' | 'video', id: string, brand?: string): Promise<{ carousel: string; video: string } | 'unknown' | 'not_found'>;
  /** Resolves every project linked from any brand's weekly posts, plus all of the user's brands with signed avatars. */
  projectBrands(userId: string): Promise<ProjectBrandLookup>;
}

// Ported from the open-source Brand Studio (skills/personal-brand-os/scripts/open-viewer.mjs): the same reading of
// a brand workspace, on files kept in storage instead of a folder. Names and defaults are the open-source ones.
const BUILTIN_CAROUSELS: Record<string, { label: string; accent: string }> = {
  'editorial-paper': { label: 'Editorial Paper', accent: '#D95D39' },
  'dark-neon': { label: 'Dark Neon', accent: '#38BDF8' },
  'bold-creator': { label: 'Bold Creator', accent: '#FFD23F' },
};
const SLUG = /^[a-z0-9][a-z0-9-_]{0,60}$/i;
// Colours and font names from workspace files end up in style attributes on the page: plain values only.
const COLOR = /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\(\s*[\d.]+%?(\s*[,\s/]\s*[\d.]+%?){2,3}\s*\))$/i;
const FONT = /^[a-z0-9][a-z0-9 ._-]{0,47}$/i;
const LOOK_DEFAULTS: Record<string, string> = { paper: '#FAF7F2', ink: '#18181B', accent: '#F29356', accent2: '#F29356' };
const plain = (pattern: RegExp, value: unknown, fallback: string) => (typeof value === 'string' && pattern.test(value.trim()) ? value.trim() : fallback);
const IMAGE = /\.(png|jpg|jpeg|webp)$/i;
const VIDEO = /\.(mp4|mov|webm)$/i;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_OFFSET: Record<string, number> = { mon: 0, tue: 1, wed: 2, thu: 3, fri: 4, sat: 5, sun: 6 };

const humanize = (slug: string) => slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
const field = (md: string, label: string) => new RegExp(`\\*\\*${label}:\\*\\*\\s*(.+)`, 'i').exec(md)?.[1]?.trim() ?? '';

const slugify = (raw: string) => {
  const clean = raw
    .toLowerCase()
    .replace(/^@/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return clean && clean !== 'default' ? clean : 'main';
};

/** The brand's name, handle and keyword, from the brief's `**Label:** value` lines. */
export function parseBrandBrief(md: string) {
  const get = (label: string) => field(md, label).replace(/`/g, '').trim();
  return { displayName: get('Display Name') || 'Your Brand', handle: get('Locked Handle') || '@yourhandle', keyword: get('Keyword') || 'GUIDE' };
}

const extractTime = (md: string, dateLine: string): string => {
  const direct = (field(md, 'Publish Time') || field(md, 'Scheduled Time') || field(md, 'Time') || field(md, 'Scheduled')).replace(/`/g, '').trim();
  if (direct) return direct.replace(/^\d{4}-\d{2}-\d{2}\s*(?:at|·|-|@)?\s*/i, '').trim();
  const inline = dateLine.replace(/^\d{4}-\d{2}-\d{2}\s*(?:at|·|-|@)?\s*/i, '').trim();
  return /\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b\d{1,2}:\d{2}\b/i.test(inline) ? inline : '';
};

const PROJECT_NONE = /^(?:none|n\/a|na|tbd|todo|null)$/i;

const extractProject = (md: string): string => {
  const raw = (field(md, 'Project') || field(md, 'Storyboard') || field(md, 'Video Project')).replace(/`/g, '').trim();
  const candidates = [
    /\/projects\/([a-z0-9][a-z0-9_-]{0,80})/i.exec(raw)?.[1],
    /^\[?([a-z0-9][a-z0-9_-]{0,80})\]?(?:[\s(,|—–-]|$)/i.exec(raw)?.[1],
    /\/projects\/([a-z0-9][a-z0-9_-]{0,80})/i.exec(md)?.[1],
    /Project in ContentSkills:\s*`?([a-z0-9][a-z0-9_-]{0,80})`?/i.exec(md)?.[1],
  ];
  for (const candidate of candidates) {
    const clean = candidate?.trim() ?? '';
    if (clean && !PROJECT_NONE.test(clean) && SLUG.test(clean)) return clean;
  }
  return '';
};

/** A post card (`post.md`): its title, its `**Label:** value` lines and its `## Hook`, `## Caption`, `## Script` sections. */
export function parsePostMd(md: string) {
  const sections: Record<string, string> = {};
  for (const part of md.split(/^##\s+/m).slice(1)) {
    const line = part.indexOf('\n');
    if (line !== -1) sections[part.slice(0, line).trim().toLowerCase()] = part.slice(line + 1).trim();
  }
  const date = field(md, 'Date');
  return {
    title: /^#\s+(.+)$/m.exec(md)?.[1]?.trim() ?? 'Post',
    day: field(md, 'Day'),
    date,
    time: extractTime(md, date),
    project: extractProject(md),
    platform: field(md, 'Platform'),
    format: field(md, 'Format'),
    pillar: field(md, 'Pillar'),
    goal: field(md, 'Goal'),
    keyword: field(md, 'DM Keyword').replace(/`/g, ''),
    status: field(md, 'Status') || 'Draft',
    hook: sections.hook ?? sections['hook / title'] ?? '',
    caption: sections.caption ?? sections['post copy'] ?? sections.thread ?? '',
    script: sections.script ?? sections['spoken script'] ?? '',
  };
}

// Calendar days, without a time zone: a week is the same seven days wherever the service runs.
const isoDay = (text: string): Date | null => {
  const match = /(\d{4})-(\d{2})-(\d{2})/.exec(text);
  return match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
};
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 86_400_000);
const toIso = (date: Date) => date.toISOString().slice(0, 10);
const dayLabel = (date: Date) => `${DAYS[date.getUTCDay()]}, ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
function weekLabel(start: Date): string {
  const end = addDays(start, 6);
  const [m1, m2] = [MONTHS[start.getUTCMonth()], MONTHS[end.getUTCMonth()]];
  if (start.getUTCFullYear() !== end.getUTCFullYear()) return `${m1} ${start.getUTCDate()}, ${start.getUTCFullYear()} – ${m2} ${end.getUTCDate()}, ${end.getUTCFullYear()}`;
  return start.getUTCMonth() === end.getUTCMonth() ? `${m1} ${start.getUTCDate()} – ${end.getUTCDate()}, ${end.getUTCFullYear()}` : `${m1} ${start.getUTCDate()} – ${m2} ${end.getUTCDate()}, ${end.getUTCFullYear()}`;
}

export function makeStudioService(deps: { db: Db; storage: ObjectStorage; catalog: CatalogIndex; assetsUrl?: string | null; now?: () => Date }): StudioService {
  const { db, storage, catalog } = deps;
  const now = deps.now ?? (() => new Date());

  /** Ensures the user has a primary brand row, seeded from their legacy `users.brand_brief` if present. */
  async function ensureDefaultBrand(userId: string): Promise<Selectable<BrandsTable>> {
    const existing = await db
      .selectFrom('brands')
      .selectAll()
      .where('owner_id', '=', userId)
      .where('is_default', '=', true)
      .executeTakeFirst();
    if (existing) return existing;
    const user = await db.selectFrom('users').select('brand_brief').where('id', '=', userId).executeTakeFirst();
    const brief = parseBrandBrief(user?.brand_brief ?? '');
    const slug = brief.handle !== '@yourhandle' ? slugify(brief.handle) : brief.displayName !== 'Your Brand' ? slugify(brief.displayName) : 'main';
    try {
      return await db
        .insertInto('brands')
        .values({
          owner_id: userId,
          slug,
          workspace_slug: 'default',
          display_name: brief.displayName,
          handle: brief.handle,
          description: '',
          accent: LOOK_DEFAULTS.accent!,
          brand_brief: null,
          is_default: true,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    } catch (error) {
      if (isUniqueViolation(error)) {
        const retry = await db.selectFrom('brands').selectAll().where('owner_id', '=', userId).orderBy('is_default', 'desc').orderBy('created_at', 'asc').executeTakeFirst();
        if (retry) return retry;
      }
      throw error;
    }
  }

  /** Resolves an optional brand slug into the `brands` row and its `brand_files.brand_slug` workspace key. */
  async function resolveBrand(userId: string, brand?: string): Promise<{ row: Selectable<BrandsTable>; workspaceSlug: string } | null> {
    if (!brand || brand === 'default') {
      const row = await ensureDefaultBrand(userId);
      return { row, workspaceSlug: row.workspace_slug };
    }
    const row = await db.selectFrom('brands').selectAll().where('owner_id', '=', userId).where('slug', '=', brand).executeTakeFirst();
    if (!row) return null;
    return { row, workspaceSlug: row.workspace_slug };
  }

  /** Summarizes one brand row using pre-fetched ready files belonging to its workspace. */
  async function summarize(row: Selectable<BrandsTable>, files: { path: string; storage_key: string }[], userBrief: string | null): Promise<BrandSummary> {
    const parsedBrief = parseBrandBrief(row.brand_brief ?? (row.is_default ? userBrief ?? '' : ''));
    const displayName = row.display_name && row.display_name !== 'Your Brand' ? row.display_name : parsedBrief.displayName;
    const handle = row.handle && row.handle !== '@yourhandle' ? row.handle : parsedBrief.handle;
    const paths = files.map((f) => f.path);
    const weekIds = [...new Set(paths.filter((p) => p.startsWith('weeks/')).map((p) => p.split('/')[1]).filter(Boolean) as string[])].sort();
    const postFolders = new Set(
      paths
        .filter((p) => p.startsWith('weeks/'))
        .map((p) => p.split('/'))
        .filter((parts) => parts.length >= 4 && /^\d{2}-/.test(parts[2] ?? ''))
        .map((parts) => `${parts[1]}/${parts[2]}`),
    );
    const latestWeek = weekIds.at(-1);
    const latestStart = latestWeek ? isoDay(latestWeek) : null;
    const avatarEntry = files.find((f) => f.path.startsWith('style/assets/') && !f.path.slice('style/assets/'.length).includes('/') && IMAGE.test(f.path));

    // Reconcile which linked ContentSkills projects already have a delivered video/slides or a finished status in this Brand Studio.
    const postMeta = new Map<string, { hasMedia: boolean; postMdKey: string | null }>();
    for (const f of files) {
      if (!f.path.startsWith('weeks/')) continue;
      const parts = f.path.split('/');
      if (parts.length !== 4 || !/^\d{2}-/.test(parts[2] ?? '')) continue;
      const folderKey = `${parts[1]}/${parts[2]}`;
      const fileName = parts[3]!;
      const entry = postMeta.get(folderKey) ?? { hasMedia: false, postMdKey: null };
      if (fileName.toLowerCase() === 'post.md') entry.postMdKey = f.storage_key;
      else if (VIDEO.test(fileName) || /^slide-\d+\.(png|jpg|jpeg|webp)$/i.test(fileName)) entry.hasMedia = true;
      postMeta.set(folderKey, entry);
    }
    const deliveredProjects = new Set<string>();
    await Promise.all(
      [...postMeta.values()].map(async ({ hasMedia, postMdKey }) => {
        if (!postMdKey) return;
        const md = await storage.readText(postMdKey);
        if (!md) return;
        const projectSlug = extractProject(md);
        if (!projectSlug) return;
        const status = field(md, 'Status');
        if (hasMedia || /rendered|scheduled|published|posted|done|complete|live/i.test(status)) {
          deliveredProjects.add(projectSlug);
        }
      }),
    );

    return {
      slug: row.slug,
      displayName,
      handle,
      description: row.description,
      accent: plain(COLOR, row.accent, LOOK_DEFAULTS.accent!),
      avatar: avatarEntry ? await storage.createDownloadUrl(avatarEntry.storage_key, 3600) : null,
      isDefault: row.is_default,
      autoApprove: row.auto_approve,
      weekCount: weekIds.length,
      postCount: postFolders.size,
      latestWeekLabel: latestStart ? weekLabel(latestStart) : latestWeek ?? null,
      deliveredProjects: [...deliveredProjects].sort(),
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
    };
  }

  /** The workspace as the open-source Studio sees its folder: every file by path, text read on demand, media as links. */
  async function workspace(userId: string, workspaceSlug: string) {
    const rows = await db
      .selectFrom('brand_files')
      .select(['path', 'storage_key'])
      .where('owner_id', '=', userId)
      .where('brand_slug', '=', workspaceSlug)
      .where('status', '=', 'ready')
      .orderBy('path')
      .limit(3000)
      .execute();
    const keys = new Map(rows.map((row) => [row.path, row.storage_key]));
    const paths = rows.map((row) => row.path);
    const text = async (path: string) => (keys.has(path) ? ((await storage.readText(keys.get(path)!)) ?? '') : '');
    const object = async (path: string): Promise<Loose | null> => {
      try {
        const parsed = JSON.parse(await text(path)) as unknown;
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Loose) : null;
      } catch {
        return null;
      }
    };
    const link = (path: string) => storage.createDownloadUrl(keys.get(path)!, 3600);
    /** The names directly inside a folder, and the files directly in it. */
    const folders = (dir: string) => [...new Set(paths.filter((path) => path.startsWith(`${dir}/`)).map((path) => path.slice(dir.length + 1).split('/')).filter((parts) => parts.length > 1).map((parts) => parts[0]!))].sort();
    const filesIn = (dir: string) => paths.filter((path) => path.startsWith(`${dir}/`) && !path.slice(dir.length + 1).includes('/')).map((path) => path.slice(dir.length + 1)).sort();
    return { text, object, link, folders, filesIn };
  }

  async function read(userId: string, brand?: string): Promise<(StudioData & { styles: Map<string, Loose>; workspaceSlug: string }) | 'not_found'> {
    const resolved = await resolveBrand(userId, brand);
    if (!resolved) return 'not_found';
    const { row, workspaceSlug } = resolved;
    const [space, user] = await Promise.all([workspace(userId, workspaceSlug), db.selectFrom('users').select('brand_brief').where('id', '=', userId).executeTakeFirst()]);
    const effectiveBrief = row.brand_brief ?? (row.is_default ? user?.brand_brief ?? '' : '');
    const brief = parseBrandBrief(effectiveBrief);
    const displayName = row.display_name && row.display_name !== 'Your Brand' ? row.display_name : brief.displayName;
    const handle = row.handle && row.handle !== '@yourhandle' ? row.handle : brief.handle;
    const activeJson = (await space.object('style/active.json')) ?? {};
    const active = { carousel: typeof activeJson.carousel === 'string' ? activeJson.carousel : 'editorial-paper', video: typeof activeJson.video === 'string' ? activeJson.video : 'editorial' };
    const avatarFile = space.filesIn('style/assets').find((name) => IMAGE.test(name));

    // --- Weeks: weeks/<monday>/calendar.md and one folder per post
    const weeks = await Promise.all(
      space.folders('weeks').map(async (week) => {
        const calendar = await space.text(`weeks/${week}/calendar.md`);
        const start = isoDay(week) ?? isoDay(/\*\*(?:Start Date|Week of):\*\*\s*(\d{4}-\d{2}-\d{2})/i.exec(calendar)?.[1] ?? '') ?? isoDay(toIso(now()))!;
        const posts = await Promise.all(
          space
            .folders(`weeks/${week}`)
            .filter((name) => /^\d{2}-/.test(name))
            .map(async (folder, index): Promise<Post> => {
              const dir = `weeks/${week}/${folder}`;
              const parsed = parsePostMd((await space.text(`${dir}/post.md`)) || `# ${folder}`);
              const key = (parsed.day || folder.split('-')[1] || '').slice(0, 3).toLowerCase();
              const date = isoDay(parsed.date) ?? addDays(start, DAY_OFFSET[key] ?? index);
              const files = space.filesIn(dir);
              const video = files.find((name) => VIDEO.test(name));
              const { date: _written, ...rest } = parsed;
              return {
                folder,
                ...rest,
                dateIso: toIso(date),
                dateLabel: dayLabel(date),
                slides: await Promise.all(files.filter((name) => /^slide-\d+\.(png|jpg|jpeg|webp)$/i.test(name)).map((name) => space.link(`${dir}/${name}`))),
                video: video ? await space.link(`${dir}/${video}`) : null,
                projectThumb: null,
                // An X thread is written as "**1/5:** …" paragraphs.
                tweets: parsed.platform.toLowerCase() === 'x' && parsed.caption ? parsed.caption.split(/\n(?=\*\*\d+\/\d+:?\*\*)/).map((tweet) => tweet.replace(/^\*\*\d+\/\d+:?\*\*\s*/, '').trim()).filter(Boolean) : [],
              };
            }),
        );
        return { id: week, startDate: toIso(start), label: weekLabel(start), posts };
      }),
    );
    const allPosts = weeks.flatMap((week) => week.posts);
    // Resolve a preview still from any linked video project owned by this user.
    const linkedNames = [...new Set(allPosts.map((post) => post.project).filter(Boolean))];
    if (linkedNames.length > 0) {
      const thumbRows = await db
        .selectFrom('files')
        .innerJoin('projects', 'projects.id', 'files.project_id')
        .select(['projects.name', 'files.path', 'files.storage_key'])
        .where('projects.owner_id', '=', userId)
        .where('projects.name', 'in', linkedNames)
        .where('files.status', '=', 'ready')
        .orderBy('files.path')
        .execute();
      const thumbByProject = new Map<string, string>();
      const priority = (path: string) => (path.startsWith('out/review/') ? 0 : path.startsWith('out/stills/') ? 1 : path.startsWith('out/frames/') ? 2 : 9);
      const best = new Map<string, { score: number; key: string }>();
      for (const row of thumbRows) {
        if (!IMAGE.test(row.path)) continue;
        const score = priority(row.path);
        if (score >= 9) continue;
        const prev = best.get(row.name);
        if (!prev || score < prev.score) best.set(row.name, { score, key: row.storage_key });
      }
      await Promise.all(
        [...best.entries()].map(async ([name, entry]) => {
          thumbByProject.set(name, await storage.createDownloadUrl(entry.key, 3600));
        }),
      );
      for (const post of allPosts) {
        if (post.project) post.projectThumb = thumbByProject.get(post.project) ?? null;
      }
    }

    // --- Carousel styles: style/carousels/<slug>/ with style.json, instructions.md and sample slides
    const custom: CarouselStyle[] = [];
    for (const id of space.folders('style/carousels')) {
      const dir = `style/carousels/${id}`;
      const [style, instructions] = [(await space.object(`${dir}/style.json`)) ?? {}, (await space.text(`${dir}/instructions.md`)).trim()];
      // A folder named after a starter template counts only once it has instructions of its own.
      if (!SLUG.test(id) || (id in BUILTIN_CAROUSELS && !instructions)) continue;
      let slides = await Promise.all(space.filesIn(dir).filter((name) => IMAGE.test(name) && !/^avatar/i.test(name)).map((name) => space.link(`${dir}/${name}`)));
      // The default style with no samples of its own is shown by the first carousel made in it.
      if (slides.length === 0 && id === active.carousel) slides = allPosts.find((post) => post.slides.length > 0)?.slides ?? [];
      const notes: string[] = Array.isArray(style.notes) ? style.notes.map(String) : [];
      custom.push({
        id,
        label: typeof style.name === 'string' ? style.name : humanize(id),
        desc: String(style.description ?? style.carousel?.graphicStyle ?? notes[0] ?? 'Custom carousel style saved in style/carousels/'),
        isDefault: id === active.carousel,
        slides,
        colors: { paper: plain(COLOR, style.colors?.paper, '#FAF7F2'), ink: plain(COLOR, style.colors?.ink, '#18181B'), accent: plain(COLOR, style.colors?.accent, '#F29356') },
        fonts: { display: plain(FONT, style.fonts?.display, 'Georgia'), text: plain(FONT, style.fonts?.text, 'Inter') },
        instructions: instructions || notes.map((note) => `- ${note}`).join('\n') || `No instructions written yet. Ask your agent to write instructions for the ${id} carousel style.`,
      });
    }
    const activeCustom = custom.find((style) => style.id === active.carousel);
    const accent = plain(COLOR, activeCustom?.colors.accent ?? row.accent ?? BUILTIN_CAROUSELS[active.carousel]?.accent, LOOK_DEFAULTS.accent!);

    // --- Video styles: the library's themes, each with the brand's own adjustments (style/videos/<theme>/), and
    // styles of the brand's own (style/videos/<anything else>/), such as one cloned from a reference reel.
    const builtin = catalog.all().filter((collection) => collection.kind === 'theme');
    const themeIds = new Set(builtin.map((theme) => theme.slug));
    const overrides = new Map<string, VideoStyle>();
    const customVideos: VideoStyle[] = [];
    const styles = new Map<string, Loose>();
    for (const id of space.folders('style/videos')) {
      if (!SLUG.test(id)) continue;
      const dir = `style/videos/${id}`;
      const [style, instructions, files] = [(await space.object(`${dir}/style.json`)) ?? {}, (await space.text(`${dir}/instructions.md`)).trim(), space.filesIn(dir)];
      const [video, image] = [files.find((name) => VIDEO.test(name)), files.find((name) => IMAGE.test(name))];
      const base = String(style.video?.baseTheme ?? style.baseTheme ?? (themeIds.has(id) ? id : 'editorial'));
      const record: VideoStyle = {
        id,
        label: typeof style.name === 'string' ? style.name : humanize(id),
        baseTheme: themeIds.has(base) ? base : 'editorial',
        desc: typeof style.description === 'string' ? style.description : 'Custom video style saved in style/videos/',
        colors: { paper: plain(COLOR, style.colors?.paper, '#141414'), ink: plain(COLOR, style.colors?.ink, '#F5EFEA'), accent: plain(COLOR, style.colors?.accent, accent), accent2: plain(COLOR, style.colors?.accent2, accent) },
        fonts: { display: plain(FONT, style.fonts?.display, 'Montserrat'), text: plain(FONT, style.fonts?.text, 'Inter') },
        instructions,
        previewVideo: video ? await space.link(`${dir}/${video}`) : null,
        previewImage: image ? await space.link(`${dir}/${image}`) : null,
        isDefault: id === active.video,
      };
      styles.set(id, style);
      (themeIds.has(id) ? overrides : new Map([[id, record]])).set(id, record);
      if (!themeIds.has(id)) customVideos.push(record);
    }
    const themes = builtin.map((theme): VideoStyle => {
      const look = (theme.manifest.look ?? {}) as Loose;
      const own = overrides.get(theme.slug);
      const thumb = theme.thumb && deps.assetsUrl ? `${deps.assetsUrl}/${theme.thumb}` : null;
      return {
        id: theme.slug,
        label: own?.label ?? theme.title,
        baseTheme: theme.slug,
        desc: own?.desc ?? (theme.summary ?? `The ${theme.title} theme.`).slice(0, 160),
        colors: own?.colors ?? { paper: plain(COLOR, look.surface, '#120c2e'), ink: plain(COLOR, look.ink, '#efeaff'), accent: plain(COLOR, look.accent, '#3dffa8'), accent2: plain(COLOR, look.accent2 ?? look.line, '#ff4fd8') },
        fonts: own?.fonts ?? { display: plain(FONT, look.head, 'Inter'), text: plain(FONT, look.body, 'Inter') },
        instructions: own?.instructions || `# ${theme.title} — Video Style Instructions\n- Base theme: the built-in \`${theme.slug}\` theme.\n- Summary: ${theme.summary ?? 'A built-in video theme.'}`,
        isCustomized: Boolean(own),
        thumbUrl: thumb ?? own?.previewImage ?? null,
        isDefault: theme.slug === active.video,
      };
    });
    const activeVideo = customVideos.find((style) => style.id === active.video) ?? themes.find((style) => style.id === active.video) ?? themes[0];

    return {
      brand: {
        slug: row.slug,
        displayName,
        handle,
        description: row.description,
        avatar: avatarFile ? await space.link(`style/assets/${avatarFile}`) : null,
        accent,
        isDefault: row.is_default,
        autoApprove: row.auto_approve,
      },
      active: {
        carousel: active.carousel,
        carouselLabel: activeCustom?.label ?? BUILTIN_CAROUSELS[active.carousel]?.label ?? humanize(active.carousel),
        video: active.video,
        videoLabel: activeVideo?.label ?? humanize(active.video),
      },
      weeks,
      carouselStyles: { builtin: Object.entries(BUILTIN_CAROUSELS).map(([id, style]) => ({ id, ...style, isDefault: id === active.carousel })), custom },
      videoStyles: { custom: customVideos, themes },
      styles,
      workspaceSlug,
    };
  }

  return {
    async listBrands(userId) {
      await ensureDefaultBrand(userId);
      const [rows, allFiles, user] = await Promise.all([
        db.selectFrom('brands').selectAll().where('owner_id', '=', userId).orderBy('is_default', 'desc').orderBy('created_at', 'asc').execute(),
        db.selectFrom('brand_files').select(['brand_slug', 'path', 'storage_key']).where('owner_id', '=', userId).where('status', '=', 'ready').execute(),
        db.selectFrom('users').select('brand_brief').where('id', '=', userId).executeTakeFirst(),
      ]);
      const bySlug = new Map<string, { path: string; storage_key: string }[]>();
      for (const f of allFiles) {
        const list = bySlug.get(f.brand_slug) ?? [];
        list.push(f);
        bySlug.set(f.brand_slug, list);
      }
      return Promise.all(rows.map((row) => summarize(row, bySlug.get(row.workspace_slug) ?? [], user?.brand_brief ?? null)));
    },

    async createBrand(userId, input) {
      if (input.slug === 'default') return { t: 'reserved' };
      await ensureDefaultBrand(userId);
      const count = await db.selectFrom('brands').select((eb) => eb.fn.countAll<string>().as('n')).where('owner_id', '=', userId).executeTakeFirstOrThrow();
      if (Number(count.n) >= MAX_BRANDS) return { t: 'limit_reached' };
      let row: Selectable<BrandsTable>;
      try {
        row = await db
          .insertInto('brands')
          .values({
            owner_id: userId,
            slug: input.slug,
            workspace_slug: input.slug,
            display_name: input.displayName.trim(),
            handle: (input.handle ?? '').trim(),
            description: (input.description ?? '').trim(),
            accent: plain(COLOR, input.accent, LOOK_DEFAULTS.accent!),
            brand_brief: input.brandBrief ?? null,
            is_default: false,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
      } catch (error) {
        if (isUniqueViolation(error)) return { t: 'exists' };
        throw error;
      }
      return { t: 'ok', brand: await summarize(row, [], null) };
    },

    async updateBrand(userId, slug, input) {
      await ensureDefaultBrand(userId);
      const existing = await db.selectFrom('brands').selectAll().where('owner_id', '=', userId).where('slug', '=', slug).executeTakeFirst();
      if (!existing) return { t: 'not_found' };
      const values: Record<string, unknown> = {};
      if (input.displayName !== undefined) values.display_name = input.displayName.trim();
      if (input.handle !== undefined) values.handle = input.handle.trim();
      if (input.description !== undefined) values.description = input.description.trim();
      if (input.accent !== undefined) values.accent = plain(COLOR, input.accent, existing.accent);
      if (input.brandBrief !== undefined) values.brand_brief = input.brandBrief;
      const updated = Object.keys(values).length
        ? await db.updateTable('brands').set(values).where('id', '=', existing.id).returningAll().executeTakeFirstOrThrow()
        : existing;
      if (existing.is_default && input.brandBrief !== undefined) {
        await db.updateTable('users').set({ brand_brief: input.brandBrief }).where('id', '=', userId).execute();
      }
      const files = await db
        .selectFrom('brand_files')
        .select(['path', 'storage_key'])
        .where('owner_id', '=', userId)
        .where('brand_slug', '=', updated.workspace_slug)
        .where('status', '=', 'ready')
        .execute();
      const user = await db.selectFrom('users').select('brand_brief').where('id', '=', userId).executeTakeFirst();
      return { t: 'ok', brand: await summarize(updated, files, user?.brand_brief ?? null) };
    },

    async setPrimaryBrand(userId, slug) {
      await ensureDefaultBrand(userId);
      const target = await db.selectFrom('brands').selectAll().where('owner_id', '=', userId).where('slug', '=', slug).executeTakeFirst();
      if (!target) return { t: 'not_found' };
      const user = await db.selectFrom('users').select('brand_brief').where('id', '=', userId).executeTakeFirst();
      const updated = await db.transaction().execute(async (trx) => {
        // Preserve legacy users.brand_brief on the outgoing primary brand before promoting the new one.
        if (user?.brand_brief) {
          await trx
            .updateTable('brands')
            .set({ brand_brief: user.brand_brief })
            .where('owner_id', '=', userId)
            .where('is_default', '=', true)
            .where('brand_brief', 'is', null)
            .execute();
        }
        await trx.updateTable('brands').set({ is_default: false }).where('owner_id', '=', userId).execute();
        const next = await trx.updateTable('brands').set({ is_default: true }).where('id', '=', target.id).returningAll().executeTakeFirstOrThrow();
        if (next.brand_brief !== null) {
          await trx.updateTable('users').set({ brand_brief: next.brand_brief }).where('id', '=', userId).execute();
        }
        return next;
      });
      const files = await db
        .selectFrom('brand_files')
        .select(['path', 'storage_key'])
        .where('owner_id', '=', userId)
        .where('brand_slug', '=', updated.workspace_slug)
        .where('status', '=', 'ready')
        .execute();
      return { t: 'ok', brand: await summarize(updated, files, updated.brand_brief ?? user?.brand_brief ?? null) };
    },

    async setAutoApprove(userId, slug, enabled) {
      await ensureDefaultBrand(userId);
      const target = await db.selectFrom('brands').selectAll().where('owner_id', '=', userId).where('slug', '=', slug).executeTakeFirst();
      if (!target) return { t: 'not_found' };
      const updated = await db
        .updateTable('brands')
        .set({ auto_approve: enabled })
        .where('id', '=', target.id)
        .returningAll()
        .executeTakeFirstOrThrow();
      const [files, user] = await Promise.all([
        db
          .selectFrom('brand_files')
          .select(['path', 'storage_key'])
          .where('owner_id', '=', userId)
          .where('brand_slug', '=', updated.workspace_slug)
          .where('status', '=', 'ready')
          .execute(),
        db.selectFrom('users').select('brand_brief').where('id', '=', userId).executeTakeFirst(),
      ]);
      return { t: 'ok', brand: await summarize(updated, files, updated.brand_brief ?? user?.brand_brief ?? null) };
    },

    async deleteBrand(userId, slug) {
      const existing = await db.selectFrom('brands').selectAll().where('owner_id', '=', userId).where('slug', '=', slug).executeTakeFirst();
      if (!existing) return { t: 'not_found' };
      if (existing.is_default) return { t: 'is_default' };
      const files = await db
        .selectFrom('brand_files')
        .select(['id', 'storage_key'])
        .where('owner_id', '=', userId)
        .where('brand_slug', '=', existing.workspace_slug)
        .execute();
      if (files.length > 0) {
        await storage.remove(files.map((f) => f.storage_key));
        await db.deleteFrom('brand_files').where('owner_id', '=', userId).where('brand_slug', '=', existing.workspace_slug).execute();
      }
      await db.deleteFrom('brands').where('id', '=', existing.id).execute();
      return { t: 'ok' };
    },

    async data(userId, brand) {
      const result = await read(userId, brand);
      if (result === 'not_found') return 'not_found';
      const { styles: _styles, workspaceSlug: _workspaceSlug, ...data } = result;
      return data;
    },

    async projectBrands(userId) {
      const rows = await db
        .selectFrom('brands')
        .select(['slug', 'workspace_slug', 'display_name', 'handle', 'accent', 'is_default', 'auto_approve'])
        .where('owner_id', '=', userId)
        .orderBy('is_default', 'desc')
        .orderBy('created_at', 'asc')
        .execute();
      if (rows.length === 0) return { byProject: new Map(), brands: [] };

      const files = await db
        .selectFrom('brand_files')
        .select(['brand_slug', 'path', 'storage_key'])
        .where('owner_id', '=', userId)
        .where('status', '=', 'ready')
        .where((eb) => eb.or([eb('path', 'like', 'style/assets/%'), eb('path', 'like', 'weeks/%/post.md')]))
        .execute();

      const avatarKeyByWorkspace = new Map<string, string>();
      const postFiles: { workspaceSlug: string; storageKey: string }[] = [];
      for (const file of files) {
        if (file.path.startsWith('style/assets/') && !file.path.slice('style/assets/'.length).includes('/') && IMAGE.test(file.path) && !avatarKeyByWorkspace.has(file.brand_slug)) {
          avatarKeyByWorkspace.set(file.brand_slug, file.storage_key);
        } else if (/^weeks\/[^/]+\/[^/]+\/post\.md$/i.test(file.path)) {
          postFiles.push({ workspaceSlug: file.brand_slug, storageKey: file.storage_key });
        }
      }

      const brandByWorkspace = new Map<string, ProjectBrand>();
      const brands: (ProjectBrand & { handle: string; workspaceSlug: string; autoApprove: boolean })[] = await Promise.all(
        rows.map(async (row) => {
          const avatarKey = avatarKeyByWorkspace.get(row.workspace_slug);
          const info: ProjectBrand = {
            slug: row.slug,
            displayName: row.display_name,
            accent: plain(COLOR, row.accent, '#F29356'),
            avatar: avatarKey ? await storage.createDownloadUrl(avatarKey, 3600) : null,
          };
          brandByWorkspace.set(row.workspace_slug, info);
          return { ...info, handle: row.handle, workspaceSlug: row.workspace_slug, autoApprove: row.auto_approve };
        }),
      );

      const byProject = new Map<string, ProjectBrand>();
      await Promise.all(
        postFiles.map(async ({ workspaceSlug, storageKey }) => {
          const info = brandByWorkspace.get(workspaceSlug);
          if (!info) return;
          const md = await storage.readText(storageKey);
          if (!md) return;
          const projectSlug = extractProject(md);
          if (projectSlug && !byProject.has(projectSlug)) byProject.set(projectSlug, info);
        }),
      );

      return { byProject, brands };
    },

    async setDefault(userId, kind, id, brand) {
      if (!SLUG.test(id)) return 'unknown';
      const data = await read(userId, brand);
      if (data === 'not_found') return 'not_found';
      const known = kind === 'carousel' ? [...Object.keys(BUILTIN_CAROUSELS), ...data.carouselStyles.custom.map((style) => style.id)] : [...data.videoStyles.custom, ...data.videoStyles.themes].map((style) => style.id);
      if (!known.includes(id)) return 'unknown';
      const current = { carousel: data.active.carousel, video: data.active.video, [kind]: id };
      const body = `${JSON.stringify(current, null, 2)}\n`;
      const key = brandStorageKey(userId, 'style/active.json', data.workspaceSlug);
      await storage.putText(key, body, 'application/json; charset=utf-8');
      const values = { status: 'ready' as const, bytes: Buffer.byteLength(body) };
      await db
        .insertInto('brand_files')
        .values({ owner_id: userId, brand_slug: data.workspaceSlug, path: 'style/active.json', storage_key: key, content_type: 'application/json; charset=utf-8', ...values })
        .onConflict((conflict) => conflict.columns(['owner_id', 'brand_slug', 'path']).doUpdateSet(values))
        .execute();

      // A default video style is carried to the video editor, as the open-source Studio does (syncContentskillsProfile):
      // the user's name and handle where they have none yet, and their style profile.
      const chosen = kind === 'video' ? (data.videoStyles.custom.find((style) => style.id === id) ?? data.videoStyles.themes.find((style) => style.id === id)) : undefined;
      const user = chosen ? await db.selectFrom('users').select(['settings', 'style', 'brand_brief']).where('id', '=', userId).executeTakeFirst() : undefined;
      if (chosen && user) {
        const brief = parseBrandBrief(user.brand_brief ?? '');
        const brandName = data.brand.displayName !== 'Your Brand' ? data.brand.displayName : brief.displayName;
        const brandHandle = data.brand.handle !== '@yourhandle' ? data.brand.handle : brief.handle;
        const settings = { ...user.settings } as Loose;
        const me = { ...(settings.me ?? {}) } as Record<string, unknown>;
        if (!me.name && brandName !== 'Your Brand') me.name = brandName;
        if (!me.handle && brandHandle !== '@yourhandle') me.handle = brandHandle.replace(/^@/, '');
        if (!me.keyword && brief.keyword !== 'GUIDE') me.keyword = brief.keyword;
        settings.me = me;
        const existing = (user.style ?? {}) as Loose;
        const authored = data.styles.get(id) ?? {};
        const cap = (authored.captions && typeof authored.captions === 'object' ? authored.captions : {}) as Loose;
        const { colors, fonts } = chosen;
        const profile = {
          ...existing,
          name: `${brandName} — ${chosen.label}`,
          theme: chosen.baseTheme,
          made: toIso(now()),
          colors: { accent: colors.accent ?? '#F29356', accent2: colors.accent2 ?? colors.accent ?? '#D97438', accent3: colors.paper ?? '#FAF7F2', ink: colors.ink ?? '#141414', paper: colors.paper ?? '#FAF7F2' },
          fonts: { display: fonts.display ?? 'Georgia', text: fonts.text ?? 'Inter' },
          captions: {
            font: plain(FONT, cap.font, fonts.display ?? 'Montserrat'),
            weight: Number(cap.weight) || 700,
            size: Number(cap.size) || 6.2,
            case: typeof cap.case === 'string' ? cap.case : 'none',
            color: plain(COLOR, cap.color, '#FAF7F2'),
            tracking: -0.01,
            highlight: cap.highlight ?? { mode: 'color', color: colors.accent ?? '#F29356' },
            background: cap.background ?? { mode: 'box', color: plain(COLOR, cap.bg, colors.ink ?? '#141414'), opacity: 0.94, radius: 0.06 },
            future: 'show',
            words: Number(cap.words) || 3,
            shadow: false,
          },
          pace: authored.pace && typeof authored.pace === 'object' ? authored.pace : { cutsPerSecond: 0.4, medianShot: 2.0, textOnScreen: 0.5 },
          prefs: Array.isArray(existing.prefs) ? existing.prefs : [],
          notes: [`Synced from Personal Brand OS (${brandName} / ${brandHandle}).`, `Active video style: ${chosen.label} (base theme: ${chosen.baseTheme}).`],
        };
        await db.updateTable('users').set({ settings: json(settings), style: json(profile) }).where('id', '=', userId).execute();
      }
      return { carousel: current.carousel, video: current.video };
    },
  };
}
