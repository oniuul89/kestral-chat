import type { Metadata } from 'next';
import { AdminRouteClient } from '@/components/admin/AdminRouteClient';

export const metadata: Metadata = {
  title: 'Kestrel Admin — Operations Console',
  description: 'Protected administration console for Kestrel real-time messaging.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminPage() {
  return <AdminRouteClient />;
}
