import type { Metadata } from 'next';
import { QueueView } from './queue-view';

export const metadata: Metadata = { title: 'Render queue — ContentSkills' };

export default function QueuePage() {
  return <QueueView />;
}
