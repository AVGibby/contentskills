import { ApiSpec } from '@contentskills/api-schema';
import type { FastifyInstance } from 'fastify';
import { ClientError, notFound } from '../lib/errors';
import { route } from '../lib/route';
import type { JobService } from '../services/job.service';

export function jobRoutes(app: FastifyInstance, options: { jobs: JobService }) {
  const { jobs } = options;

  route(app, ApiSpec.jobs.start, async ({ user, params, body }) => {
    const result = await jobs.start(user.userId, params.name, body);
    switch (result.t) {
      case 'ok':
        return result.job;
      case 'project_not_found':
        throw notFound('That project');
      case 'not_valid':
        throw new ClientError(422, 'storyboard_not_valid', `Fix the storyboard's ${result.problems.length} problem(s) first: ${result.problems.slice(0, 3).join(' ')}`);
      case 'approval_required':
        throw new ClientError(409, 'approval_required', 'The final video is only made from a storyboard the user approved. Send them the project page and wait; stills and the sketch need no approval.');
      case 'busy':
        throw new ClientError(409, 'job_in_progress', 'This project already has a job queued or running. Wait for it to finish.');
      case 'missing_input':
        throw new ClientError(422, 'job_input_missing', result.message);
      case 'queue_unavailable':
        throw new ClientError(503, 'queue_unavailable', 'Rendering is unavailable right now. Try again shortly.');
    }
  });

  route(app, ApiSpec.jobs.list, async ({ user, params }) => {
    const list = await jobs.list(user.userId, params.name);
    if (!list) throw notFound('That project');
    return { jobs: list };
  });

  route(app, ApiSpec.jobs.get, async ({ user, params }) => {
    const job = await jobs.get(user.userId, params.id);
    if (!job) throw notFound('That job');
    return job;
  });

  route(app, ApiSpec.jobs.queue, async ({ user }) => jobs.queue(user.userId));

  route(app, ApiSpec.jobs.reorder, async ({ user, body }) => {
    const result = await jobs.reorder(user.userId, body.ids);
    switch (result.t) {
      case 'ok':
        return result.queue;
      case 'not_found':
        throw notFound('One or more of those jobs');
    }
  });

  route(app, ApiSpec.jobs.cancel, async ({ user, params }) => {
    const result = await jobs.cancel(user.userId, params.id);
    switch (result.t) {
      case 'ok':
        return result.job;
      case 'not_found':
        throw notFound('That job');
      case 'already_finished':
        throw new ClientError(409, 'job_already_finished', 'That job has already finished.');
    }
  });

  route(app, ApiSpec.jobs.updateSettings, async ({ body }) => {
    const result = await jobs.updateSettings(body.maxConcurrent);
    switch (result.t) {
      case 'ok':
        return { maxConcurrent: result.maxConcurrent };
      case 'unsupported':
        throw new ClientError(400, 'concurrency_not_configurable', 'Allowable concurrent renders can only be changed when running ContentSkills locally on your computer.');
    }
  });

  route(app, ApiSpec.jobs.pause, async ({ user, body }) => {
    const result = await jobs.pause(user.userId, body.mode);
    switch (result.t) {
      case 'ok':
        return result.queue;
      case 'unsupported':
        throw new ClientError(400, 'pause_not_supported', 'Pausing the render queue is only available when running ContentSkills locally on your computer.');
    }
  });

  route(app, ApiSpec.jobs.resume, async ({ user }) => {
    const result = await jobs.resume(user.userId);
    switch (result.t) {
      case 'ok':
        return result.queue;
      case 'unsupported':
        throw new ClientError(400, 'pause_not_supported', 'Resuming the render queue is only available when running ContentSkills locally on your computer.');
    }
  });
}
