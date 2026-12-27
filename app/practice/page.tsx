import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { redirect } from 'next/navigation';
import { checkPageAuth } from '@/lib/auth-check';

import PracticeCards from './practice-cards';

export default async function PracticePage() {
  const auth = await checkPageAuth();
  if (!auth.authenticated || !auth.username) redirect('/login');

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-5 pb-14 pt-7 sm:px-8 sm:pt-12">
      <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> 返回学习资源
      </Link>
      <h1 className="mb-7 mt-5 text-3xl font-semibold tracking-tight sm:mb-9 sm:text-4xl">专项练习</h1>

      <PracticeCards />
    </main>
  );
}
