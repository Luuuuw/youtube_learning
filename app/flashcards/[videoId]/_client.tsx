'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, AlertTriangle, ArrowLeft } from 'lucide-react';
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

type DimChoice = 'all' | Dimension;

const DIM_META: { key: Dimension; label: string }[] = [
  { key: 'vocab', label: '词汇' },
  { key: 'listening', label: '听力' },
  { key: 'sentence', label: '句型' },
];

function getAuthHeaders(): Record<string, string> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('ve-session-token') : '';
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function isDue(state: CardWithState['state']): boolean {
  if (!state) return true; // 新卡也算到期
  const dueDate = state.nextReview || state.due;
  if (!dueDate) return true;
  return new Date(dueDate).getTime() <= Date.now();
}

interface Props {
  videoId: string;
}

export default function VideoFlashcardsClient({ videoId }: Props) {
  const [cards, setCards] = useState<CardWithState[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [reviewing, setReviewing] = useState<{ dimension: DimChoice; practiceOnly: boolean } | null>(null);

  const loadCards = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const qs = new URLSearchParams({ videoId });
      const r = await fetch(`/api/flashcards?${qs.toString()}`, { headers: getAuthHeaders() });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      setCards(data.cards || []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '加载卡片失败');
      setCards([]);
    } finally {
      setLoading(false);
    }
  }, [videoId]);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  // 3 维度统计
  const stats = useMemo(() => {
    const s: Record<Dimension, { total: number; due: number }> = {
      vocab: { total: 0, due: 0 },
      listening: { total: 0, due: 0 },
      sentence: { total: 0, due: 0 },
    };
    for (const c of cards) {
      s[c.dimension].total++;
      if (isDue(c.state)) s[c.dimension].due++;
    }
    return s;
  }, [cards]);

  const totalCount = cards.length;
  const totalDue = stats.vocab.due + stats.listening.due + stats.sentence.due;

  const reviewCards = useMemo(() => {
    if (!reviewing) return [];
    return cards.filter(card =>
      (reviewing.dimension === 'all' || card.dimension === reviewing.dimension) &&
      (reviewing.practiceOnly || isDue(card.state)),
    );
  }, [cards, reviewing]);

  const onComplete = useCallback(() => {
    // 返回时重新加载到期状态。
    setReviewing(null);
    loadCards();
  }, [loadCards]);

  if (loading) {
    return (
      <div className="bg-card border border-border rounded-xl p-12 text-center text-sm text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin mx-auto mb-2" />
        加载卡片中...
      </div>
    );
  }

  if (err) {
    return (
      <div className="max-w-2xl mx-auto bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-400 text-sm rounded-md px-3 py-2 flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
        <div>加载失败：{err}</div>
      </div>
    );
  }

  // 复习模式
  if (reviewing !== null) {
    const label = reviewing.dimension === 'all'
      ? '全部卡片'
      : DIM_META.find(d => d.key === reviewing.dimension)?.label;
    return (
      <>
        <div className="max-w-2xl mx-auto mb-4 flex items-center justify-between text-sm">
          <button
            type="button"
            onClick={onComplete}
            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            返回视频闪卡
          </button>
          <span className="text-muted-foreground">
            {reviewing.practiceOnly ? '回看' : '正在复习'} · <span className="text-foreground font-medium">{label}</span>
          </span>
        </div>
        <FlashcardReview
          practiceOnly={reviewing.practiceOnly}
          cards={reviewCards}
          onReturn={onComplete}
        />
      </>
    );
  }

  // 统计面板
  return (
    <>
      {totalCount === 0 ? (
        <div className="max-w-2xl mx-auto bg-card border border-border rounded-xl p-12 text-center">
          <h2 className="text-xl font-semibold mb-2">这个视频还没有闪卡</h2>
          <p className="text-sm text-muted-foreground">可以在视频里把想记住的词加入闪卡。</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-6">
            {DIM_META.map(d => {
              const s = stats[d.key];
              const disabled = s.total === 0;
              return (
                <button
                  key={d.key}
                  type="button"
                  disabled={disabled}
                  onClick={() => setReviewing({ dimension: d.key, practiceOnly: s.due === 0 })}
                  className={`text-left border border-border rounded-xl p-5 transition-colors ${disabled ? 'bg-muted/30 cursor-not-allowed opacity-60' : 'bg-card hover:bg-muted/50 cursor-pointer'}`}
                >
                  <div className="text-sm font-medium mb-1">{d.label}</div>
                  <div className="text-2xl font-bold">{s.total} <span className="text-xs text-muted-foreground font-normal">张</span></div>
                  <div className="text-xs text-muted-foreground mt-1">
                    {s.due > 0
                      ? <>{s.due} 张待复习</>
                      : s.total > 0 ? '回看卡片' : '暂无卡片'}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="max-w-2xl mx-auto bg-card border border-border rounded-xl p-6 text-center">
            <div className="text-sm text-muted-foreground mb-3">
              共 <b className="text-foreground">{totalCount}</b> 张卡片，待复习 <b className="text-foreground">{totalDue}</b> 张
            </div>
            <button
              type="button"
              onClick={() => setReviewing({ dimension: 'all', practiceOnly: totalDue === 0 })}
              className="rounded-md bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground hover:opacity-90"
            >
              {totalDue > 0 ? '开始复习' : '回看全部卡片'}
            </button>
            {totalDue === 0 && (
              <div className="text-xs text-muted-foreground mt-3">目前没有待复习的卡片</div>
            )}
          </div>
        </>
      )}
    </>
  );
}
