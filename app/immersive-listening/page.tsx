import Link from 'next/link';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { redirect } from 'next/navigation';
import { checkPageAuth } from '@/lib/auth-check';
import ImmersiveLesson from './lesson';
import { lessons } from './lessons';

export default async function ImmersiveListeningPage({ searchParams }: { searchParams: Promise<{ lesson?: string | string[] }> }) {
  const auth = await checkPageAuth();
  if (!auth.authenticated || !auth.username) redirect('/login');

  const { lesson: slug } = await searchParams;
  const lesson = lessons.find(entry => entry.slug === slug);
  if (lesson) return <ImmersiveLesson key={lesson.slug} account={auth.username} lesson={lesson} />;

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-5 pb-14 pt-7 sm:px-8 sm:pt-12">
      <Link href="/practice" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden="true" className="h-4 w-4" /> 返回专项练习
      </Link>
      <h1 className="mb-7 mt-5 text-3xl font-semibold tracking-tight sm:mb-9 sm:text-4xl">沉浸听力</h1>
      <nav aria-label="听力课程" className="divide-y divide-border border-y border-border">
        {lessons.map(({ slug, episode, description }) => (
          <Link key={slug} href={{ pathname: '/immersive-listening', query: { lesson: slug } }} className="group flex min-h-24 items-center justify-between gap-4 py-4 hover:bg-muted/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold">{episode.hook}</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>
            </div>
            <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
          </Link>
        ))}
      </nav>
    </main>
  );
}
