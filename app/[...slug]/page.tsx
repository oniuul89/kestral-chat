import { redirect } from 'next/navigation';

export default async function SlugPage({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}) {
  const resolved = await params;
  const tab = resolved.slug?.[0];
  const validTabs = ['chats', 'contacts', 'groups', 'settings', 'admin'];
  if (tab && validTabs.includes(tab)) {
    redirect(`/?tab=${tab}`);
  }
  redirect('/');
}
