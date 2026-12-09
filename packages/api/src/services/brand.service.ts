import type { BrandFile, CarouselJob } from '@contentskills/api-schema';
import { isUniqueViolation, json, type BrandFilesTable, type Db, type JobsTable } from '@contentskills/db';
import { RENDER_QUEUE, type JobQueue } from '@contentskills/queue';
import { storageKey, type ObjectStorage, type UploadTarget } from '@contentskills/storage';
import type { Selectable } from 'kysely';

export const MAX_BRAND_FILES = 3000;
const MAX_MEDIA_BYTES = 300 * 1024 * 1024;
const TYPES: Record<string, string> = {
  md: 'text/markdown; charset=utf-8', json: 'application/json; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  webp: 'image/webp', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
};
const typeOf = (path: string) => TYPES[path.split('.').pop()!.toLowerCase()] ?? 'application/octet-stream';

export const brandStorageKey = (userId: string, path: string, brandSlug = 'default') =>
  brandSlug === 'default' ? `users/${userId}/brand/${path}` : `users/${userId}/brands/${brandSlug}/${path}`;

export interface BrandService {
  list(userId: string, prefix?: string, brand?: string): Promise<BrandFile[] | 'brand_not_found'>;
  readText(userId: string, path: string, brand?: string): Promise<string | null | 'brand_not_found'>;
  writeText(userId: string, path: string, text: string, brand?: string): Promise<BrandFile | 'limit_reached' | 'brand_not_found'>;
  createUpload(userId: string, path: string, brand?: string): Promise<{ file: BrandFile; upload: UploadTarget } | 'limit_reached' | 'brand_not_found'>;
  completeUpload(userId: string, id: string): Promise<BrandFile | 'not_found' | 'not_uploaded' | 'too_large'>;
  /** Copies a ready file of one of the user's projects into the workspace. */
  copyFromProject(userId: string, input: { brand?: string; project: string; file: string; to: string }): Promise<BrandFile | 'not_found' | 'limit_reached' | 'brand_not_found'>;
  /** Copies a ready file of the workspace into one of the user's projects, as an upload of that project. */
  copyToProject(userId: string, input: { brand?: string; file: string; project: string; to: string }): Promise<{ project: string; path: string; bytes: number | null } | 'not_found' | 'project_not_found' | 'brand_not_found'>;
  /** Starts drawing a carousel's slides from a style and a slides file already in the workspace. */
  renderCarousel(userId: string, input: { brand?: string; style: string; slides: string; out: string }): Promise<{ t: 'ok'; job: CarouselJob } | { t: 'missing'; path: string } | { t: 'brand_not_found' } | { t: 'busy' } | { t: 'queue_unavailable' }>;
  carouselJob(userId: string, id: string): Promise<CarouselJob | null>;
  /** Removes the file at `prefix`, or everything under it when it names a folder. */
  remove(userId: string, prefix: string, brand?: string): Promise<number | 'brand_not_found'>;
}

/**
 * A user's brand workspaces: one isolated folder per brand (weeks/, style/, references/, raw-videos/),
 * kept in object storage, one object per file. The primary brand uses `brand_slug = 'default'`.
 */
export function makeBrandService(deps: { db: Db; storage: ObjectStorage; queue: JobQueue }): BrandService {
  const { db, storage, queue } = deps;

  /** Resolves an optional brand slug to its immutable storage workspace slug. */
  const resolveSlug = async (userId: string, brand?: string): Promise<string | null> => {
    if (!brand || brand === 'default') {
      const primary = await db.selectFrom('brands').select('workspace_slug').where('owner_id', '=', userId).where('is_default', '=', true).executeTakeFirst();
      return primary?.workspace_slug ?? 'default';
    }
    const row = await db.selectFrom('brands').select('workspace_slug').where('owner_id', '=', userId).where('slug', '=', brand).executeTakeFirst();
    return row ? row.workspace_slug : null;
  };

  const toFile = async (row: Selectable<BrandFilesTable>): Promise<BrandFile> => ({
    id: row.id,
    path: row.path,
    bytes: row.bytes === null ? null : Number(row.bytes),
    status: row.status,
    url: row.status === 'ready' ? await storage.createDownloadUrl(row.storage_key, 3600) : null,
  });

  const full = async (userId: string, brandSlug: string, path: string) => {
    const existing = await db
      .selectFrom('brand_files')
      .select('id')
      .where('owner_id', '=', userId)
      .where('brand_slug', '=', brandSlug)
      .where('path', '=', path)
      .executeTakeFirst();
    if (existing) return false;
    const count = await db
      .selectFrom('brand_files')
      .select((eb) => eb.fn.countAll<string>().as('n'))
      .where('owner_id', '=', userId)
      .where('brand_slug', '=', brandSlug)
      .executeTakeFirstOrThrow();
    return Number(count.n) >= MAX_BRAND_FILES;
  };

  const upsert = (userId: string, brandSlug: string, path: string, values: { status: 'pending' | 'ready'; bytes: number | null }) =>
    db
      .insertInto('brand_files')
      .values({ owner_id: userId, brand_slug: brandSlug, path, storage_key: brandStorageKey(userId, path, brandSlug), content_type: typeOf(path), ...values })
      .onConflict((conflict) => conflict.columns(['owner_id', 'brand_slug', 'path']).doUpdateSet(values))
      .returningAll()
      .executeTakeFirstOrThrow();

  /** Rows at a path or under a folder. A prefix is matched on whole path segments, never as a pattern. */
  const under = (userId: string, brandSlug: string, prefix: string) => {
    const folder = prefix.replace(/\/+$/, '');
    return db
      .selectFrom('brand_files')
      .selectAll()
      .where('owner_id', '=', userId)
      .where('brand_slug', '=', brandSlug)
      .where((eb) => eb.or([eb('path', '=', folder), eb(eb.fn('left', ['path', eb.val(folder.length + 1)]), '=', `${folder}/`)]));
  };

  const toJob = async (row: Selectable<JobsTable>): Promise<CarouselJob> => {
    const input = row.input as { out?: unknown; brand?: unknown };
    const out = String(input.out ?? '');
    const brandSlug = typeof input.brand === 'string' && input.brand ? input.brand : 'default';
    const slides = row.status === 'succeeded' ? (await under(row.owner_id, brandSlug, out).orderBy('path').execute()).filter((file) => /\/slide-\d+\.png$/.test(file.path)) : [];
    return { id: row.id, status: row.status, step: row.step, error: row.error, out, slides: await Promise.all(slides.map(toFile)) };
  };

  return {
    async renderCarousel(userId, input) {
      const brandSlug = await resolveSlug(userId, input.brand);
      if (!brandSlug) return { t: 'brand_not_found' };
      for (const path of [input.style, input.slides]) {
        const row = await db
          .selectFrom('brand_files')
          .select('status')
          .where('owner_id', '=', userId)
          .where('brand_slug', '=', brandSlug)
          .where('path', '=', path)
          .executeTakeFirst();
        if (row?.status !== 'ready') return { t: 'missing', path };
      }
      let row: Selectable<JobsTable>;
      try {
        row = await db
          .insertInto('jobs')
          .values({ owner_id: userId, project_id: null, kind: 'carousel', revision: 0, input: json({ style: input.style, slides: input.slides, out: input.out, brand: brandSlug }) })
          .returningAll()
          .executeTakeFirstOrThrow();
      } catch (error) {
        // The database allows one carousel at a time per user.
        if (isUniqueViolation(error)) return { t: 'busy' };
        throw error;
      }
      try {
        await queue.enqueue(RENDER_QUEUE, { jobId: row.id });
      } catch {
        await db.updateTable('jobs').set({ status: 'failed', error: 'The job could not be queued.', finished_at: new Date() }).where('id', '=', row.id).execute();
        return { t: 'queue_unavailable' };
      }
      return { t: 'ok', job: await toJob(row) };
    },
    async copyFromProject(userId, input) {
      const brandSlug = await resolveSlug(userId, input.brand);
      if (!brandSlug) return 'brand_not_found';
      const source = await db
        .selectFrom('files')
        .innerJoin('projects', 'projects.id', 'files.project_id')
        .select(['files.storage_key', 'files.bytes'])
        .where('projects.owner_id', '=', userId)
        .where('projects.name', '=', input.project)
        .where('files.path', '=', input.file)
        .where('files.status', '=', 'ready')
        .executeTakeFirst();
      if (!source) return 'not_found';
      if (await full(userId, brandSlug, input.to)) return 'limit_reached';
      await storage.copy(source.storage_key, brandStorageKey(userId, input.to, brandSlug));
      return toFile(await upsert(userId, brandSlug, input.to, { status: 'ready', bytes: source.bytes === null ? null : Number(source.bytes) }));
    },
    async copyToProject(userId, input) {
      const brandSlug = await resolveSlug(userId, input.brand);
      if (!brandSlug) return 'brand_not_found';
      const source = await db
        .selectFrom('brand_files')
        .select(['storage_key', 'bytes', 'content_type'])
        .where('owner_id', '=', userId)
        .where('brand_slug', '=', brandSlug)
        .where('path', '=', input.file)
        .where('status', '=', 'ready')
        .executeTakeFirst();
      if (!source) return 'not_found';
      const project = await db.selectFrom('projects').select('id').where('owner_id', '=', userId).where('name', '=', input.project).executeTakeFirst();
      if (!project) return 'project_not_found';
      const key = storageKey(userId, project.id, input.to);
      await storage.copy(source.storage_key, key);
      const values = { content_type: source.content_type, bytes: source.bytes, status: 'ready' as const };
      await db
        .insertInto('files')
        .values({ owner_id: userId, project_id: project.id, path: input.to, role: 'upload', storage_key: key, ...values })
        .onConflict((conflict) => conflict.columns(['project_id', 'path']).doUpdateSet({ ...values, role: 'upload' }))
        .execute();
      return { project: input.project, path: input.to, bytes: source.bytes === null ? null : Number(source.bytes) };
    },
    async carouselJob(userId, id) {
      const row = await db.selectFrom('jobs').selectAll().where('owner_id', '=', userId).where('id', '=', id).where('kind', '=', 'carousel').executeTakeFirst();
      return row ? toJob(row) : null;
    },
    async list(userId, prefix, brand) {
      const brandSlug = await resolveSlug(userId, brand);
      if (!brandSlug) return 'brand_not_found';
      const rows = await (prefix
        ? under(userId, brandSlug, prefix)
        : db.selectFrom('brand_files').selectAll().where('owner_id', '=', userId).where('brand_slug', '=', brandSlug))
        .orderBy('path')
        .limit(MAX_BRAND_FILES)
        .execute();
      return Promise.all(rows.map(toFile));
    },
    async readText(userId, path, brand) {
      const brandSlug = await resolveSlug(userId, brand);
      if (!brandSlug) return 'brand_not_found';
      const row = await db
        .selectFrom('brand_files')
        .select(['storage_key', 'status'])
        .where('owner_id', '=', userId)
        .where('brand_slug', '=', brandSlug)
        .where('path', '=', path)
        .executeTakeFirst();
      return row?.status === 'ready' ? storage.readText(row.storage_key) : null;
    },
    async writeText(userId, path, text, brand) {
      const brandSlug = await resolveSlug(userId, brand);
      if (!brandSlug) return 'brand_not_found';
      if (await full(userId, brandSlug, path)) return 'limit_reached';
      await storage.putText(brandStorageKey(userId, path, brandSlug), text, typeOf(path));
      return toFile(await upsert(userId, brandSlug, path, { status: 'ready', bytes: Buffer.byteLength(text) }));
    },
    async createUpload(userId, path, brand) {
      const brandSlug = await resolveSlug(userId, brand);
      if (!brandSlug) return 'brand_not_found';
      if (await full(userId, brandSlug, path)) return 'limit_reached';
      const row = await upsert(userId, brandSlug, path, { status: 'pending', bytes: null });
      return { file: await toFile(row), upload: await storage.createUploadTarget(row.storage_key, row.content_type) };
    },
    async completeUpload(userId, id) {
      const row = await db.selectFrom('brand_files').selectAll().where('owner_id', '=', userId).where('id', '=', id).executeTakeFirst();
      if (!row) return 'not_found';
      const bytes = await storage.size(row.storage_key);
      if (bytes === null) return 'not_uploaded';
      if (bytes > MAX_MEDIA_BYTES) {
        await storage.remove([row.storage_key]);
        await db.deleteFrom('brand_files').where('id', '=', row.id).execute();
        return 'too_large';
      }
      return toFile(await db.updateTable('brand_files').set({ status: 'ready', bytes }).where('id', '=', row.id).returningAll().executeTakeFirstOrThrow());
    },
    async remove(userId, prefix, brand) {
      const brandSlug = await resolveSlug(userId, brand);
      if (!brandSlug) return 'brand_not_found';
      const rows = await under(userId, brandSlug, prefix).execute();
      if (rows.length === 0) return 0;
      await storage.remove(rows.map((row) => row.storage_key));
      await db.deleteFrom('brand_files').where('owner_id', '=', userId).where('id', 'in', rows.map((row) => row.id)).execute();
      return rows.length;
    },
  };
}
