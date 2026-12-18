import { redirect } from 'next/navigation';
import ShadowingRoutes from '@/components/shadowing-routes';
import { checkPageAuth } from '@/lib/auth-check';
import { getVideoList } from '@/lib/videos';

export default async function ShadowingPage() {
  const auth = await checkPageAuth();
  if (!auth.authenticated || !auth.username) redirect('/login');

  const videos = getVideoList().filter(video =>
    video.accent === 'american' || video.accent === 'british'
  );

  return <ShadowingRoutes videos={videos} account={auth.username} />;
}
