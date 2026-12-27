import { redirect } from 'next/navigation';
import { checkPageAuth } from '@/lib/auth-check';
import ImmersiveLesson from './lesson';

export default async function ImmersiveListeningPage() {
  const auth = await checkPageAuth();
  if (!auth.authenticated || !auth.username) redirect('/login');
  return <ImmersiveLesson account={auth.username} />;
}
