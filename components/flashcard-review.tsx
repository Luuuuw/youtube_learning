'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Keyboard, Loader2, X, ArrowLeft, Trash2, Bookmark,
} from 'lucide-react';
import FlashcardAudio, { FlashcardAudioHandle } from './flashcard-audio';
import { useAuth } from '@/lib/auth-context';

type Dimension = 'vocab' | 'listening' | 'sentence';
type CardType = 'recognition' | 'audio_fill' | 'cloze';
type Rating = 1 | 2 | 3 | 4;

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
  state: {
    nextReview?: string;
    due?: string;
    state: number | string;
    reps: number;
    stability?: number;
    difficulty?: number;
  } | null;
}

interface Props {
  cards: CardWithState[];
  onComplete?: () => void;
  onReturn?: () => void;
  returnLabel?: string;
  practiceOnly?: boolean;
}

const DIMENSION_LABELS = { vocab: '词汇', listening: '听力', sentence: '句型' };
const RATINGS: { rating: Rating; label: string }[] = [
  { rating: 1, label: '忘了' },
  { rating: 2, label: '有点模糊' },
  { rating: 3, label: '记得' },
  { rating: 4, label: '很容易' },
];

// 简易 markdown bold parser: `**xxx**` -> <strong>xxx</strong>
function renderBold(text: string): React.ReactNode[] {
  if (!text) return [];
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) => {
    const m = p.match(/^\*\*([^*]+)\*\*$/);
    if (m) {
      return <strong key={i} className="text-foreground font-semibold">{m[1]}</strong>;
    }
    return <span key={i}>{p}</span>;
  });
}

function getAuthHeaders(): Record<string, string> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('ve-session-token') : '';
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function FlashcardReview({ cards, onComplete, onReturn, returnLabel = '返回视频闪卡', practiceOnly = false }: Props) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [shownAt, setShownAt] = useState<number>(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [finishedCount, setFinishedCount] = useState(0);

  const audioRef = useRef<FlashcardAudioHandle>(null);
  const completedRef = useRef(false);
  const { role, userCode } = useAuth();
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());
  const pending = useRef(false);
  const [favoriteOverrides, setFavoriteOverrides] = useState<Record<string, boolean>>({});
  const [savingFavorite, setSavingFavorite] = useState(false);

  const visibleCards = cards.filter(item => !deletedIds.has(item.id));
  const total = visibleCards.length;
  const card = currentIndex < total ? visibleCards[currentIndex] : null;
  const isDone = cards.length > 0 && currentIndex >= total;

  const isFavorite = card ? (favoriteOverrides[card.id] ?? card.favorite ?? false) : false;
  const toggleFavorite = async () => {
    if (!card || pending.current) return;
    pending.current = true;
    setSavingFavorite(true);
    setError(null);
    try {
      const response = await fetch('/api/flashcards', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ cardId: card.id, favorite: !isFavorite }),
      });
      if (!response.ok) throw new Error('收藏状态保存失败，请重试');
      setFavoriteOverrides(previous => ({ ...previous, [card.id]: !isFavorite }));
    } catch {
      setError('收藏状态保存失败，请重试');
    } finally {
      pending.current = false;
      setSavingFavorite(false);
    }
  };

  const canDelete = !practiceOnly && card && (
    (userCode !== null && card.owner === userCode) || (role === 'admin' && card.owner === '__shared__')
  );

  const [deleting, setDeleting] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  useEffect(() => { setDeleteConfirm(false); }, [currentIndex]);

  const handleDelete = useCallback(async () => {
    if (!card || !canDelete || pending.current) return;
    if (!deleteConfirm) { setDeleteConfirm(true); return; }
    pending.current = true;
    setError(null);
    setDeleting(true);
    setDeleteConfirm(false);
    try {
      const token = localStorage.getItem('ve-session-token');
      const res = await fetch(`/api/flashcards?id=${card.id}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) { const d = await res.json(); throw new Error(d.error); }
      setDeletedIds(ids => new Set(ids).add(card.id));
      setFlipped(false);
      setShownAt(Date.now());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      pending.current = false;
      setDeleting(false);
    }
  }, [card, canDelete, deleteConfirm]);

  // 触发 onComplete（只一次）
  useEffect(() => {
    if (isDone && !completedRef.current) {
      completedRef.current = true;
      onComplete?.();
    }
  }, [isDone, onComplete]);

  // 翻面
  const flip = useCallback(() => {
    if (!card) return;
    setFlipped(true);
  }, [card]);

  const advance = useCallback(() => {
    setFinishedCount(count => count + 1);
    setCurrentIndex(index => index + 1);
    setFlipped(false);
    setShownAt(Date.now());
  }, []);

  // 提交评分
  const submitRating = useCallback(async (rating: Rating) => {
    if (!card || !flipped || practiceOnly || pending.current) return;
    pending.current = true;
    setSubmitting(true);
    setError(null);
    const durationMs = Date.now() - shownAt;
    try {
      const r = await fetch('/api/flashcards/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ cardId: card.id, rating, durationMs }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        throw new Error(d.error || `HTTP ${r.status}`);
      }
      advance();
    } catch (e) {
      setError(e instanceof Error ? e.message : '提交失败');
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }, [advance, card, flipped, practiceOnly, shownAt]);

  // 重放音频
  const replayAudio = useCallback(() => {
    audioRef.current?.replay();
  }, []);

  // 键盘
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // 忽略输入框内的按键
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) {
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setShowHelp(s => !s);
        return;
      }
      if (showHelp && e.key === 'Escape') {
        e.preventDefault();
        setShowHelp(false);
        return;
      }
      if (!card || showHelp || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === ' ' || e.code === 'Space') {
        if (!flipped && !t?.closest('button, a')) {
          e.preventDefault();
          flip();
        }
        return;
      }
      if (flipped && !practiceOnly && (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4')) {
        e.preventDefault();
        submitRating(Number(e.key) as Rating);
        return;
      }
      if ((e.key === 'a' || e.key === 'A') && (card.dimension === 'listening' || flipped)) {
        e.preventDefault();
        replayAudio();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [card, flipped, flip, submitRating, replayAudio, showHelp, practiceOnly]);

  // 切换卡片时重置 shownAt
  useEffect(() => {
    setShownAt(Date.now());
  }, [currentIndex]);

  // 空 cards
  if (cards.length === 0) {
    return (
      <div className="max-w-2xl mx-auto bg-card border border-border rounded-xl p-12 text-center">
        <h2 className="text-xl font-semibold mb-2">{practiceOnly ? '还没有收藏的闪卡' : '没有待复习的卡片'}</h2>
        {onReturn ? (
          <button type="button" onClick={onReturn} className="mt-3 rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted">
            {returnLabel}
          </button>
        ) : (
          <Link href="/" className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted">
            <ArrowLeft className="h-4 w-4" />
            回首页
          </Link>
        )}
      </div>
    );
  }

  // 完成
  if (isDone) {
    return (
      <div className="max-w-2xl mx-auto bg-card border border-border rounded-xl p-12 text-center">
        <h2 className="text-xl font-semibold mb-2">{finishedCount > 0 ? `已复习 ${finishedCount} 张` : '没有待复习的卡片'}</h2>
        {onReturn ? (
          <button type="button" onClick={onReturn} className="mt-3 rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted">
            {returnLabel}
          </button>
        ) : (
          <Link href="/" className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-sm hover:bg-muted">
            <ArrowLeft className="h-4 w-4" />
            回首页
          </Link>
        )}
      </div>
    );
  }

  if (!card) return null;

  const front = card.dimension === 'listening' ? card.front.replace(/^\(听音频\)\s*/, '') : card.front;
  const back = card.dimension === 'vocab' && card.source === 'ai'
    ? card.back.replace(/\s+\([a-z.?]+(?: [a-z]+)*, [ABC][12]\)$/i, '')
    : card.back;
  const showAudio = typeof card.audioStart === 'number' && (card.dimension === 'listening' || flipped);
  const pct = total === 0 ? 0 : (currentIndex / total) * 100;

  return (
    <div className="max-w-2xl mx-auto">
      {/* 顶部进度 */}
      <div className="mb-6">
        <div className="flex items-center justify-between mb-2 text-sm">
          <span className="text-muted-foreground">第 {currentIndex + 1} 张 · 共 {total} 张</span>
          <button
            type="button"
            onClick={() => setShowHelp(s => !s)}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            title="键盘帮助 (?)"
          >
            <Keyboard className="h-3.5 w-3.5" />
            键盘 (?)
          </button>
        </div>
        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-foreground/35 transition-[width] duration-300 motion-reduce:transition-none"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* 卡片 */}
      <div className="bg-card border border-border rounded-2xl p-5 sm:p-8">
        <div className="flex items-center justify-between gap-2 mb-5">
          <span className="text-sm text-muted-foreground">{DIMENSION_LABELS[card.dimension]}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-pressed={isFavorite}
              disabled={savingFavorite || deleting || submitting}
              onClick={toggleFavorite}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-muted hover:text-foreground aria-pressed:text-foreground disabled:opacity-50"
            >
              <Bookmark className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} aria-hidden="true" />
              {isFavorite ? '已收藏' : '收藏'}
            </button>
          {canDelete && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs transition-colors ${
                deleteConfirm
                  ? 'bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/40'
                  : 'text-muted-foreground/50 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-500/10'
              }`}
              title={deleteConfirm ? '确认删除' : '删除此卡'}
            >
              <Trash2 className="h-3 w-3" />
              {deleting ? '...' : deleteConfirm ? '确认?' : ''}
            </button>
          )}
          </div>
        </div>

        <div className="text-xl md:text-2xl font-medium leading-relaxed whitespace-pre-line break-words">{front}</div>
        {showAudio && card.audioStart !== undefined && (
          <div className="mt-4">
            <FlashcardAudio
              key={card.id}
              ref={audioRef}
              videoId={card.videoId}
              startTime={card.audioStart}
              endTime={card.audioEnd}
              autoPlay={card.dimension === 'listening'}
            />
          </div>
        )}

        {/* 背面：答案 */}
        {flipped && (
          <div className="mt-4 pt-4 border-t border-border transition-opacity duration-200">
            <div className="text-lg md:text-xl font-semibold text-foreground leading-relaxed whitespace-pre-wrap">
              {back}
            </div>
            {card.dimension === 'vocab' && card.context && (
              <p lang="en" className="mt-3 text-sm leading-relaxed text-muted-foreground">{renderBold(card.context)}</p>
            )}
            {card.dimension === 'sentence' && card.hint && !back.includes(card.hint) && (
              <p className="mt-2 text-sm text-muted-foreground">{card.hint}</p>
            )}
          </div>
        )}

        {/* 操作区 */}
        <div className="mt-6">
          {!flipped ? (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={flip}
                className="px-6 py-2.5 text-sm font-medium bg-primary text-primary-foreground rounded-md hover:opacity-90 transition-opacity"
              >
                显示答案
              </button>
            </div>
          ) : practiceOnly ? (
            <div className="flex justify-center">
              <button type="button" onClick={advance} disabled={savingFavorite} className="rounded-md bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50">
                {currentIndex === total - 1 ? '完成复盘' : '下一张'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {RATINGS.map(r => (
                <button
                  key={r.rating}
                  type="button"
                  disabled={submitting || deleting || savingFavorite}
                  onClick={() => submitRating(r.rating)}
                  className="flex items-center justify-center gap-2 rounded-lg border border-border px-2 py-2.5 text-sm hover:bg-muted disabled:opacity-50"
                >
                  <kbd className="hidden text-xs text-muted-foreground sm:inline">{r.rating}</kbd>
                  <span>{r.label}</span>
                </button>
              ))}
            </div>
          )}

          {submitting && (
            <div className="mt-3 flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" />
              提交中...
            </div>
          )}

          {error && (
            <div className="mt-3 bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-400 text-xs rounded-md px-3 py-2 flex items-start gap-2">
              <X className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <div className="flex-1">
                <div>{error}</div>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  className="underline opacity-80 hover:opacity-100 mt-0.5"
                >
                  关闭
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 键盘帮助弹层 */}
      {showHelp && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={() => setShowHelp(false)}
        >
          <div
            className="bg-card border border-border rounded-xl p-6 max-w-sm w-full shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold flex items-center gap-1.5">
                <Keyboard className="h-4 w-4" />
                键盘快捷键
              </h3>
              <button
                type="button"
                onClick={() => setShowHelp(false)}
                className="text-muted-foreground hover:text-foreground"
                title="关闭 (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">翻面</dt>
                <dd><kbd className="px-2 py-0.5 text-xs bg-muted border border-border rounded">Space</kbd></dd>
              </div>
              {!practiceOnly && <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">评分 (翻面后)</dt>
                <dd className="flex gap-1">
                  <kbd className="px-2 py-0.5 text-xs bg-muted border border-border rounded">1</kbd>
                  <kbd className="px-2 py-0.5 text-xs bg-muted border border-border rounded">2</kbd>
                  <kbd className="px-2 py-0.5 text-xs bg-muted border border-border rounded">3</kbd>
                  <kbd className="px-2 py-0.5 text-xs bg-muted border border-border rounded">4</kbd>
                </dd>
              </div>}
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">重播原声</dt>
                <dd><kbd className="px-2 py-0.5 text-xs bg-muted border border-border rounded">A</kbd></dd>
              </div>
              <div className="flex items-center justify-between">
                <dt className="text-muted-foreground">显示 / 关闭帮助</dt>
                <dd><kbd className="px-2 py-0.5 text-xs bg-muted border border-border rounded">?</kbd></dd>
              </div>
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
