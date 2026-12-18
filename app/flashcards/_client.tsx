'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, AlertTriangle } from 'lucide-react';
import FlashcardReview from '@/components/flashcard-review';

type Dimension = 'vocab' | 'listening' | 'sentence';
type CardType = 'recognition' | 'audio_fill' | 'cloze';

interface CardWithState {
  id: string;
  favorite?: boolean;
  videoId: string;
  dimension: Dimension;
  type: CardType;
  front: string;
  back: string;
  context: string;
  audioStart?: number;
  audioEnd?: number;
  hint?: string;
  tags: string[];
  owner?: string;
  source?: string;
  word?: string;
  state: {
    nextReview?: string;
    due?: string;
    state: number | string;
    reps: number;
    stability?: number;
    difficulty?: number;
  } | null;
}

interface Stats {
  total: number;
  due: number;
  new: number;
  mastered: number;
  dimensions: Record<Dimension, number>;
  reviewsLast7d: number;
  reviewsLast30d: number;
}

type DimFilter = 'all' | 'favorites' | Dimension;

const DIM_CHIPS: { key: DimFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'vocab', label: '词汇' },
  { key: 'listening', label: '听力' },
  { key: 'sentence', label: '句型' },
  { key: 'favorites', label: '我的收藏' },
];

function getAuthHeaders(): Record<string, string> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('ve-session-token') : '';
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function FlashcardsClient() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [cards, setCards] = useState<CardWithState[]>([]);
  const [dim, setDim] = useState<DimFilter>('all');
  const [session, setSession] = useState(0);
  const [loadingStats, setLoadingStats] = useState(true);
  const [loadingCards, setLoadingCards] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    try {
      const r = await fetch('/api/flashcards/stats', { headers: getAuthHeaders() });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d: Stats = await r.json();
      setStats(d);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '加载统计失败');
    } finally {
      setLoadingStats(false);
    }
  }, []);

  const loadCards = useCallback(async (d: DimFilter, signal: AbortSignal) => {
    setLoadingCards(true);
    setErr(null);
    try {
      const qs = new URLSearchParams(d === 'favorites' ? { favorites: '1' } : { due_only: '1' });
      if (d !== 'all' && d !== 'favorites') qs.set('dimension', d);
      const r = await fetch(`/api/flashcards?${qs.toString()}`, { headers: getAuthHeaders(), signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      if (!signal.aborted) setCards(data.cards || []);
    } catch (e) {
      if (signal.aborted) return;
      setErr(e instanceof Error ? e.message : '加载卡片失败');
      setCards([]);
    } finally {
      if (!signal.aborted) setLoadingCards(false);
    }
  }, []);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useEffect(() => {
    const controller = new AbortController();
    loadCards(dim, controller.signal);
    return () => controller.abort();
  }, [dim, loadCards, session]);

  const favoritesMode = dim === 'favorites';
  const restartFavorites = () => {
    setLoadingCards(true);
    setSession(value => value + 1);
  };

  return (
    <>
      {/* Stats 区 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <StatCard label="待复习" value={stats?.due} loading={loadingStats} />
        <StatCard label="新卡" value={stats?.new} loading={loadingStats} />
        <StatCard label="全部卡片" value={stats?.total} loading={loadingStats} />
        <StatCard label="已掌握" value={stats?.mastered} loading={loadingStats} />
      </div>

      {/* 维度筛选 */}
      <div className="flex flex-wrap items-center gap-2 mb-6">
        {DIM_CHIPS.map(c => {
          const active = dim === c.key;
          const count = c.key === 'all'
            ? (stats?.total ?? 0)
            : c.key === 'favorites' ? null : (stats?.dimensions[c.key] ?? 0);
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={active}
              onClick={() => {
                if (active) return;
                setLoadingCards(true);
                setDim(c.key);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-sm transition-colors ${active ? 'border-foreground/25 bg-muted text-foreground' : 'border-transparent text-muted-foreground hover:bg-muted/60'}`}
            >
              <span>{c.label}</span>
              {count !== null && <span className="text-xs opacity-70">({count})</span>}
            </button>
          );
        })}
      </div>

      {/* 错误 */}
      {err && (
        <div className="max-w-2xl mx-auto mb-4 bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-400 text-sm rounded-md px-3 py-2 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <div>加载失败：{err}</div>
        </div>
      )}

      {/* 复习器 */}
      {loadingCards ? (
        <div className="max-w-2xl mx-auto bg-card border border-border rounded-xl p-12 text-center text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin mx-auto mb-2" />
          加载卡片中...
        </div>
      ) : (
        <FlashcardReview
          key={`${dim}-${session}`}
          cards={cards}
          onComplete={favoritesMode ? undefined : loadStats}
          practiceOnly={favoritesMode}
          onReturn={favoritesMode && cards.length > 0 ? restartFavorites : undefined}
          returnLabel="再看一遍"
        />
      )}
    </>
  );
}

function StatCard({
  label, value, loading,
}: { label: string; value: number | undefined; loading: boolean }) {
  return (
    <div className="bg-card border border-border rounded-xl p-4">
      <div className="text-xs text-muted-foreground mb-1">{label}</div>
      {loading ? (
        <div className="h-7 w-12 bg-muted rounded animate-pulse" />
      ) : (
        <div className="text-2xl font-medium tabular-nums">{value ?? 0}</div>
      )}
    </div>
  );
}
