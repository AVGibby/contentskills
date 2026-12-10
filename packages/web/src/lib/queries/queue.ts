import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from '@/lib/api';

export const queueKeys = {
  all: ['queue'] as const,
};

/** Live render queue across all projects, brands, and external CLI scripts. */
export const queueQuery = queryOptions({
  queryKey: queueKeys.all,
  queryFn: () => unwrap(api.jobs.queue()),
  refetchInterval: 4000,
  staleTime: 2000,
});
