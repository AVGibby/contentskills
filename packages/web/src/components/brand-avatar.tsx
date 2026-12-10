'use client';

import type { ProjectBrand } from '@contentskills/api-schema';
import { Tooltip } from '@mantine/core';
import Link from 'next/link';

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'B';

/** Small circular Brand Studio avatar (photo or brand-accent initials fallback), optionally linking to its studio. */
export function BrandAvatar({ brand, size = 24, link = false }: { brand: ProjectBrand; size?: number; link?: boolean }) {
  const circle = brand.avatar ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={brand.avatar}
      alt={brand.displayName}
      width={size}
      height={size}
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        objectFit: 'cover',
        display: 'block',
        flex: 'none',
        border: '1px solid var(--cs-line)',
      }}
    />
  ) : (
    <span
      aria-label={brand.displayName}
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        flex: 'none',
        display: 'inline-grid',
        placeItems: 'center',
        fontWeight: 800,
        fontSize: Math.max(9, Math.round(size * 0.42)),
        lineHeight: 1,
        color: 'var(--cs-page)',
        background: brand.accent,
        border: '1px solid var(--cs-line)',
      }}
    >
      {initialsOf(brand.displayName)}
    </span>
  );

  const label = link ? `${brand.displayName} · Open Brand Studio` : brand.displayName;
  if (link) {
    return (
      <Tooltip label={label} withArrow>
        <Link
          href={`/studio/${brand.slug}`}
          aria-label={label}
          style={{ display: 'inline-flex', alignItems: 'center', flex: 'none', textDecoration: 'none', borderRadius: '50%' }}
        >
          {circle}
        </Link>
      </Tooltip>
    );
  }
  return (
    <Tooltip label={label} withArrow>
      <span style={{ display: 'inline-flex', alignItems: 'center', flex: 'none' }}>{circle}</span>
    </Tooltip>
  );
}
