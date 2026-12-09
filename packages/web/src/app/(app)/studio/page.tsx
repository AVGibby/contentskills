import type { Metadata } from 'next';
import { BrandsList } from './brands-list';

export const metadata: Metadata = { title: 'Brand Studios — ContentSkills' };

export default function StudioListPage() {
  return <BrandsList />;
}
