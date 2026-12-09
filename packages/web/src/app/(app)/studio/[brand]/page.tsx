import type { Metadata } from 'next';
import { Studio } from '../studio';

export const metadata: Metadata = { title: 'Brand Studio — ContentSkills' };

export default async function BrandStudioPage({ params }: { params: Promise<{ brand: string }> }) {
  const { brand } = await params;
  return <Studio brand={brand} />;
}
