import { ApiSpec } from '@contentskills/api-schema';
import type { FastifyInstance } from 'fastify';
import { ClientError, notFound } from '../lib/errors';
import { route } from '../lib/route';
import { MAX_BRAND_FILES, type BrandService } from '../services/brand.service';
import { MAX_BRANDS, type StudioService } from '../services/studio.service';
import type { UserService } from '../services/user.service';

const limit = () => new ClientError(409, 'brand_limit_reached', `A brand workspace can hold up to ${MAX_BRAND_FILES} files. Remove an old week first.`);
const noBrand = (slug?: string) => new ClientError(404, 'brand_not_found', `There is no Brand Studio called "${slug ?? ''}". Create it first.`);

export function brandRoutes(app: FastifyInstance, options: { brand: BrandService; studio: StudioService; users: UserService }) {
  const { brand, studio, users } = options;

  route(app, ApiSpec.brand.listBrands, async ({ user }) => {
    await users.ensure(user);
    return { brands: await studio.listBrands(user.userId) };
  });

  route(app, ApiSpec.brand.createBrand, async ({ user, body }) => {
    await users.ensure(user);
    const result = await studio.createBrand(user.userId, body);
    switch (result.t) {
      case 'ok':
        return result.brand;
      case 'reserved':
        throw new ClientError(400, 'brand_slug_reserved', 'The slug "default" is reserved. Pick another name for your brand.');
      case 'exists':
        throw new ClientError(409, 'brand_exists', `You already have a Brand Studio called "${body.slug}". Pick another slug.`);
      case 'limit_reached':
        throw new ClientError(409, 'brands_limit_reached', `You can have up to ${MAX_BRANDS} Brand Studios. Remove an unused brand first.`);
    }
  });

  route(app, ApiSpec.brand.updateBrand, async ({ user, params, body }) => {
    await users.ensure(user);
    const result = await studio.updateBrand(user.userId, params.slug, body);
    switch (result.t) {
      case 'ok':
        return result.brand;
      case 'not_found':
        throw noBrand(params.slug);
    }
  });

  route(app, ApiSpec.brand.deleteBrand, async ({ user, params }) => {
    await users.ensure(user);
    const result = await studio.deleteBrand(user.userId, params.slug);
    switch (result.t) {
      case 'ok':
        return { deleted: true };
      case 'not_found':
        throw noBrand(params.slug);
      case 'is_default':
        throw new ClientError(409, 'cannot_delete_default_brand', 'Your primary Brand Studio cannot be deleted.');
    }
  });

  route(app, ApiSpec.brand.setPrimaryBrand, async ({ user, params }) => {
    await users.ensure(user);
    const result = await studio.setPrimaryBrand(user.userId, params.slug);
    switch (result.t) {
      case 'ok':
        return result.brand;
      case 'not_found':
        throw noBrand(params.slug);
    }
  });

  route(app, ApiSpec.brand.setAutoApprove, async ({ user, params, body }) => {
    await users.ensure(user);
    const result = await studio.setAutoApprove(user.userId, params.slug, body.enabled);
    switch (result.t) {
      case 'ok':
        return result.brand;
      case 'not_found':
        throw noBrand(params.slug);
    }
  });

  route(app, ApiSpec.brand.studioData, async ({ user, query }) => {
    await users.ensure(user);
    const data = await studio.data(user.userId, query.brand);
    if (data === 'not_found') throw noBrand(query.brand);
    return data;
  });

  route(app, ApiSpec.brand.setDefault, async ({ user, body }) => {
    await users.ensure(user);
    const active = await studio.setDefault(user.userId, body.kind, body.id, body.brand);
    if (active === 'not_found') throw noBrand(body.brand);
    if (active === 'unknown') throw new ClientError(422, 'style_unknown', `There is no ${body.kind} style called "${body.id}" in your Brand Studio.`);
    return active;
  });

  route(app, ApiSpec.brand.listFiles, async ({ user, query }) => {
    const files = await brand.list(user.userId, query.prefix, query.brand);
    if (files === 'brand_not_found') throw noBrand(query.brand);
    return { files };
  });

  route(app, ApiSpec.brand.readText, async ({ user, query }) => {
    const text = await brand.readText(user.userId, query.path, query.brand);
    if (text === 'brand_not_found') throw noBrand(query.brand);
    if (text === null) throw notFound(`"${query.path}"`);
    return { path: query.path, text };
  });

  route(app, ApiSpec.brand.writeText, async ({ user, body }) => {
    await users.ensure(user);
    const file = await brand.writeText(user.userId, body.path, body.text, body.brand);
    if (file === 'brand_not_found') throw noBrand(body.brand);
    if (file === 'limit_reached') throw limit();
    return file;
  });

  route(app, ApiSpec.brand.createUpload, async ({ user, body }) => {
    await users.ensure(user);
    const result = await brand.createUpload(user.userId, body.path, body.brand);
    if (result === 'brand_not_found') throw noBrand(body.brand);
    if (result === 'limit_reached') throw limit();
    return result;
  });

  route(app, ApiSpec.brand.copyFromProject, async ({ user, body }) => {
    const result = await brand.copyFromProject(user.userId, body);
    if (result === 'brand_not_found') throw noBrand(body.brand);
    if (result === 'not_found') throw new ClientError(404, 'file_not_found', `There is no file at ${body.file} in the project "${body.project}".`);
    if (result === 'limit_reached') throw limit();
    return result;
  });

  route(app, ApiSpec.brand.copyToProject, async ({ user, body }) => {
    const result = await brand.copyToProject(user.userId, body);
    if (result === 'brand_not_found') throw noBrand(body.brand);
    if (result === 'not_found') throw new ClientError(404, 'file_not_found', `There is no file at ${body.file} in the brand workspace.`);
    if (result === 'project_not_found') throw notFound('That project');
    return result;
  });

  route(app, ApiSpec.brand.completeUpload, async ({ user, params }) => {
    const result = await brand.completeUpload(user.userId, params.id);
    if (result === 'not_found') throw notFound('That file');
    if (result === 'not_uploaded') throw new ClientError(409, 'file_not_uploaded', 'The file has not arrived yet. Send its bytes to the upload link first.');
    if (result === 'too_large') throw new ClientError(413, 'file_too_large', 'That file is too large: a picture or clip in the brand workspace can be up to 300 MB.');
    return result;
  });

  route(app, ApiSpec.brand.removeFiles, async ({ user, query }) => {
    const deleted = await brand.remove(user.userId, query.prefix, query.brand);
    if (deleted === 'brand_not_found') throw noBrand(query.brand);
    return { deleted };
  });

  route(app, ApiSpec.brand.renderCarousel, async ({ user, body }) => {
    await users.ensure(user);
    const result = await brand.renderCarousel(user.userId, body);
    switch (result.t) {
      case 'ok':
        return result.job;
      case 'brand_not_found':
        throw noBrand(body.brand);
      case 'missing':
        throw new ClientError(422, 'brand_file_missing', `There is no file at ${result.path} in the brand workspace. Write it first.`);
      case 'busy':
        throw new ClientError(409, 'job_in_progress', 'A carousel is already being rendered. Wait for it to finish.');
      case 'queue_unavailable':
        throw new ClientError(503, 'queue_unavailable', 'Rendering is not available right now. Try again in a moment.');
    }
  });

  route(app, ApiSpec.brand.carouselJob, async ({ user, params }) => {
    const job = await brand.carouselJob(user.userId, params.id);
    if (!job) throw notFound('That carousel render');
    return job;
  });
}
