'use client';

import Link from 'next/link';
import { ChevronLeft, Headphones } from 'lucide-react';
import { useEffect, useState } from 'react';
import ShadowSpeak from './shadow-speak';
import type { VideoData } from '@/lib/videos';
import type { Subtitle } from '@/lib/vtt-parser';
import type { VideoMeta } from '@/types/video';

type Accent = 'american' | 'british';
type Progress = Partial<Record<string, string[]>>;
const labels = { american: '美音', british: '英音' };
const lessonSize = 5;

function cueKey(cue: Subtitle) {
  return JSON.stringify([cue.startTime, cue.endTime, cue.text]);
}

export default function ShadowingRoutes({ videos, account }: { videos: VideoMeta[]; account: string }) {
  const storageKey = `ve-shadowing:${account}`;
  const [accent, setAccent] = useState<Accent>('american');
  const [progress, setProgress] = useState<Progress>({});
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [lesson, setLesson] = useState<{
    video: VideoData;
    cues: Subtitle[];
    initialIndex: number;
  } | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      if (saved?.accent === 'american' || saved?.accent === 'british') setAccent(saved.accent);
      if (saved?.progress && typeof saved.progress === 'object') setProgress(saved.progress);
    } catch {}
    setReady(true);
  }, [storageKey]);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ accent, progress }));
    } catch {}
  }, [accent, progress, ready, storageKey]);

  const choices = videos.filter(video => video.accent === accent);

  async function openLesson(videoId: string) {
    setPending(videoId);
    setError('');
    try {
      const token = localStorage.getItem('ve-session-token');
      const response = await fetch(`/api/videos/${encodeURIComponent(videoId)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (response.status === 401) throw new Error('登录已过期，请重新登录后再练习。');
      if (!response.ok) throw new Error('加载视频失败，请重试。');

      const video: VideoData = await response.json();
      const cues = video.subtitles.filter(cue => {
        const duration = cue.endTime - cue.startTime;
        const words = cue.text.match(/[a-z]+(?:'[a-z]+)?/gi) ?? [];
        return cue.startTime >= 0 && duration >= 1.5 && duration <= 12 && words.length >= 5;
      }).slice(0, lessonSize);
      if (cues.length < lessonSize) throw new Error('这段视频的可练字幕不足，请选另一段。');

      const practiced = progress[videoId] ?? [];
      const next = cues.findIndex(cue => !practiced.includes(cueKey(cue)));
      setLesson({ video, cues, initialIndex: Math.max(0, next) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '加载练习失败。');
    } finally {
      setPending('');
    }
  }

  function recordPractice(videoId: string, cue: Subtitle) {
    const key = cueKey(cue);
    setProgress(previous => {
      const practiced = previous[videoId] ?? [];
      if (practiced.includes(key)) return previous;
      return { ...previous, [videoId]: [...practiced, key] };
    });
  }

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
      <Link href="/practice" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> 返回专项练习
      </Link>

      <h1 className="mt-7 flex items-center gap-3 text-3xl font-semibold tracking-tight">
        <Headphones className="h-7 w-7" /> 影子跟读
      </h1>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        选一种口音，跟着原声练五句。练习进度保存在此浏览器。
      </p>

      <div role="group" aria-label="跟读口音" className="mt-7 inline-flex gap-1 rounded-xl border border-border bg-muted p-1">
        {(['american', 'british'] as const).map(option => (
          <button
            key={option}
            type="button"
            aria-pressed={accent === option}
            disabled={!ready || !!pending}
            onClick={() => { setAccent(option); setError(''); }}
            className={`rounded-lg px-5 py-2 text-sm font-medium disabled:opacity-60 ${accent === option ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
          >
            {labels[option]}
          </button>
        ))}
      </div>

      <p className="mt-5 text-sm text-muted-foreground">按已有视频口音标签归类，片段尚未逐段听校。</p>
      {error && <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {ready && choices.length === 0 && <p className="mt-6 text-sm">这条路线暂无练习。</p>}
      <ul className="mt-5 divide-y divide-border border-y border-border">
        {choices.map(video => {
          const count = Math.min(progress[video.id]?.length ?? 0, lessonSize);
          return (
            <li key={video.id} className="flex items-center justify-between gap-4 py-4">
              <div className="min-w-0">
                <p className="font-medium leading-snug">{video.title}</p>
                <p className="mt-1 text-xs text-muted-foreground">已跟读 {count} / {lessonSize} 句</p>
              </div>
              <button
                type="button"
                disabled={!ready || !!pending}
                onClick={() => void openLesson(video.id)}
                aria-label={`练习 ${video.title}`}
                className="shrink-0 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-60"
              >
                {pending === video.id ? '加载中…' : count === lessonSize ? '再练一遍' : count ? '继续' : '开始'}
              </button>
            </li>
          );
        })}
      </ul>

      {lesson && (
        <ShadowSpeak
          open
          onClose={() => setLesson(null)}
          videoId={lesson.video.id}
          videoUrl={lesson.video.videoUrl}
          subtitles={lesson.cues}
          initialIndex={lesson.initialIndex}
          accent={accent}
          onPractice={cue => recordPractice(lesson.video.id, cue)}
        />
      )}
    </main>
  );
}
