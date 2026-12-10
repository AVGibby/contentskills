import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from '@/lib/api';

export const brandKeys = {
  list: ['brand', 'list'] as const,
  studio: (brand?: string) => ['brand', 'studio', brand ?? 'default'] as const,
};

/** All Brand Studios owned by the user, with live week and post counts. */
export const brandsQuery = queryOptions({
  queryKey: brandKeys.list,
  queryFn: () => unwrap(api.brand.listBrands()),
  refetchInterval: 15_000,
  staleTime: 10_000,
});

/** One Brand Studio's three boards. The agent writes the workspace from elsewhere, so the page keeps itself current. */
export const studioQuery = (brand?: string) =>
  queryOptions({
    queryKey: brandKeys.studio(brand),
    queryFn: () => unwrap(api.brand.studioData({ query: brand ? { brand } : {} })),
    refetchInterval: 15_000,
    // The links to slides and clips are good for an hour.
    staleTime: 10_000,
  });
