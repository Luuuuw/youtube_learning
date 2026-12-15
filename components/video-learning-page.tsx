'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { ChevronLeft, Settings, HelpCircle, Ear, EarOff, X, Keyboard, Zap, BookOpen, MessageSquare, Lightbulb, User, Brain, Mic, Clock } from 'lucide-react';
import VideoPlayer from './video-player';
import SubtitlePanel from './subtitle-panel';
import ThemeToggle from './theme-toggle';
import VideoQuiz from './video-quiz';
import ShadowSpeak from './shadow-speak';
import { Subtitle } from '@/lib/vtt-parser';
import { useAuth } from '@/lib/auth-context';
import { binarySearchSubtitleIndex, getSubtitleAtTime, buildSubtitleTranslationMap, DEFAULT_SUBTITLE_OFFSET_S } from '@/lib/subtitle-sync';
import { useSentenceLoop } from '@/hooks/use-sentence-loop';
import { useSegmentLoop } from '@/hooks/use-segment-loop';
import CurrentSubtitleCard from '@/components/current-subtitle-card';

interface VideoLearningPageProps {
  id: string;
  title: string;
  description?: string;
  videoUrl: string;
  subtitles: Subtitle[];
  zhSubtitles: Subtitle[];
  zhNeedsRetranslate?: boolean;
  subtitleOffset?: number;
}

export default function VideoLearningPage({
  id,
  title,
  description,
  videoUrl,
  subtitles,
  zhSubtitles: initialZhSubtitles,
  zhNeedsRetranslate,
  subtitleOffset = 0,
}: VideoLearningPageProps) {
  const [currentTime, setCurrentTime] = useState(0);
  const [blindMode, setBlindMode] = useState(false);
  const [zhSubtitles, setZhSubtitles] = useState(initialZhSubtitles);
  // 每视频字幕微调（delta）：管理员可在页内校准，即时生效并持久化到 meta.json
  const [subtitleOffsetDelta, setSubtitleOffsetDelta] = useState(subtitleOffset);
  const effectiveSubtitleOffset = DEFAULT_SUBTITLE_OFFSET_S + subtitleOffsetDelta;

  // Build zh translation map (same logic as SubtitlePanel)
  const subtitleZhMap = useMemo(() => buildSubtitleTranslationMap(subtitles, zhSubtitles), [subtitles, zhSubtitles]);

  const getZhText = useCallback((sub: Subtitle): string | null => {
    if (sub.translation) return sub.translation;
    return subtitleZhMap.get(sub.id) ?? null;
  }, [subtitleZhMap]);
  const [showSettings, setShowSettings] = useState(false);
  const [showOffsetPanel, setShowOffsetPanel] = useState(false);
  const [offsetSaving, setOffsetSaving] = useState(false);
  const [offsetStatus, setOffsetStatus] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [highlightWords, setHighlightWords] = useState(true);
  const [defaultSpeed, setDefaultSpeed] = useState(1);
  const [quizOpen, setQuizOpen] = useState(false);
  const [shadowSpeakOpen, setShadowSpeakOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const { loopingSubId, setLoopingSubId } = useSentenceLoop(videoRef, subtitles);
  const { segmentLoopRange, setSegmentLoopRange } = useSegmentLoop(videoRef);
  const settingsRef = useRef<HTMLDivElement>(null);
  const offsetRef = useRef<HTMLDivElement>(null);
  const lastSubtitleSyncAtRef = useRef(0);
  const activeSubtitleIndexRef = useRef(-1);
  const wasPlayingBeforeHelpRef = useRef(false);
  const { role, userCode } = useAuth();
  const isAdmin = role === 'admin';

  useEffect(() => {
    if (userCode && id) {
      const token = localStorage.getItem('ve-session-token');
      if (token) {
        fetch('/api/activity/record', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ videoId: id }),
        })
          .then(() => {
            window.dispatchEvent(new CustomEvent('ve-activity-recorded'));
          })
          .catch(() => {});
      }
    }
  }, [userCode, id]);

  // 后台翻译轮询：每隔 10s 拉一次翻译状态，翻译完成自动刷新
  const [translating, setTranslating] = useState(
    initialZhSubtitles.length === 0 || !!zhNeedsRetranslate
  );
  useEffect(() => {
    if (initialZhSubtitles.length > 0 && !zhNeedsRetranslate) return;
    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      try {
        const res = await fetch(`/api/translate-subtitles?videoId=${encodeURIComponent(id)}&check=1`, {
          headers: { Authorization: `Bearer ${localStorage.getItem('ve-session-token') || ''}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (data.done) {
            // 拉取最新字幕
            const r2 = await fetch(`/api/videos/${id}`, {
              headers: { Authorization: `Bearer ${localStorage.getItem('ve-session-token') || ''}` },
            });
            if (r2.ok) {
              const v = await r2.json();
              if (Array.isArray(v.zhSubtitles) && v.zhSubtitles.length > 0) {
                setZhSubtitles(v.zhSubtitles);
                setTranslating(false);
                return;
              }
            }
          }
        }
      } catch {}
      if (!cancelled) setTimeout(poll, 10000);
    };
    const t = setTimeout(poll, 10000);
    return () => { cancelled = true; clearTimeout(t); };
  }, [id, initialZhSubtitles.length, zhNeedsRetranslate]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('vibe-settings');
      if (saved) {
        const s = JSON.parse(saved);
        if (s.autoScroll !== undefined) setAutoScroll(s.autoScroll);
        if (s.highlightWords !== undefined) setHighlightWords(s.highlightWords);
        if (s.defaultSpeed !== undefined) setDefaultSpeed(s.defaultSpeed);
      }
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('vibe-settings', JSON.stringify({ autoScroll, highlightWords, defaultSpeed }));
    } catch {}
  }, [autoScroll, highlightWords, defaultSpeed]);

  useEffect(() => {
    if (defaultSpeed !== 1 && videoRef.current) {
      videoRef.current.playbackRate = defaultSpeed;
    }
  }, [defaultSpeed]);

  useEffect(() => {
    if (showHelp && videoRef.current) {
      wasPlayingBeforeHelpRef.current = !videoRef.current.paused;
      videoRef.current.pause();
    }
    if (!showHelp && videoRef.current && wasPlayingBeforeHelpRef.current) {
      videoRef.current.play().catch(() => {});
      wasPlayingBeforeHelpRef.current = false;
    }
  }, [showHelp]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setShowSettings(false);
      }
    };
    if (showSettings) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showSettings]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (offsetRef.current && !offsetRef.current.contains(e.target as Node)) {
        setShowOffsetPanel(false);
      }
    };
    if (showOffsetPanel) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showOffsetPanel]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (quizOpen || showHelp || shadowSpeakOpen) return;
      const video = videoRef.current;
      if (!video) return;

      switch (e.key) {
        case 'Escape':
          setShowHelp(false);
          setShowSettings(false);
          break;
        case ' ':
          e.preventDefault();
          if (video.paused) video.play();
          else video.pause();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          video.currentTime = Math.max(0, video.currentTime - 10);
          break;
        case 'ArrowRight':
          e.preventDefault();
          video.currentTime = Math.min(video.duration || 0, video.currentTime + 10);
          break;
        case 'm':
        case 'M':
          video.muted = !video.muted;
          break;
        case 'f':
        case 'F': {
          const container = video.parentElement?.parentElement;
          if (container) {
            if (document.fullscreenElement) document.exitFullscreen();
            else container.requestFullscreen();
          }
          break;
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [videoRef, quizOpen, showHelp, shadowSpeakOpen]);

  const handleTimeUpdate = useCallback((t: number) => {
    const nextActiveIndex = binarySearchSubtitleIndex(subtitles, t, effectiveSubtitleOffset);
    const indexChanged = nextActiveIndex !== activeSubtitleIndexRef.current;

    if (indexChanged) {
      activeSubtitleIndexRef.current = nextActiveIndex;
      lastSubtitleSyncAtRef.current = Date.now();
      setCurrentTime(t);
      return;
    }

    const now = Date.now();
    if (now - lastSubtitleSyncAtRef.current >= 200) {
      lastSubtitleSyncAtRef.current = now;
      setCurrentTime(t);
    }
  }, [subtitles, effectiveSubtitleOffset]);

  const handleSeek = useCallback((time: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = time;
    }
    activeSubtitleIndexRef.current = binarySearchSubtitleIndex(subtitles, time, effectiveSubtitleOffset);
    lastSubtitleSyncAtRef.current = Date.now();
    setCurrentTime(time);
  }, [subtitles, effectiveSubtitleOffset]);

  // Track current subtitle for below-video action buttons
  const currentSubRef = useRef<typeof subtitles[number] | null>(null);
  const slowReplayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const idx = binarySearchSubtitleIndex(subtitles, currentTime, effectiveSubtitleOffset);
    currentSubRef.current = (idx >= 0 && idx < subtitles.length) ? subtitles[idx] : null;
  }, [subtitles, currentTime, effectiveSubtitleOffset]);

  useEffect(() => {
    return () => {
      if (slowReplayTimerRef.current) clearTimeout(slowReplayTimerRef.current);
    };
  }, []);

  const handleToggleCurrentSentenceLoop = useCallback(() => {
    const sub = currentSubRef.current;
    if (!sub) return;
    // Mutual exclusion: cancel segment loop when starting sentence loop
    if (loopingSubId !== sub.id) {
      setSegmentLoopRange(null);
      setLoopingSubId(sub.id);
      if (videoRef.current) {
        videoRef.current.currentTime = sub.startTime;
        videoRef.current.play().catch(() => {});
      }
    } else {
      setLoopingSubId(null);
    }
  }, [loopingSubId, setLoopingSubId, setSegmentLoopRange, videoRef]);

  const handleSlowReplayCurrent = useCallback(() => {
    const sub = currentSubRef.current;
    const video = videoRef.current;
    if (!sub || !video) return;
    if (slowReplayTimerRef.current) {
      clearTimeout(slowReplayTimerRef.current);
      slowReplayTimerRef.current = null;
    }
    const prevRate = video.playbackRate || 1;
    video.currentTime = sub.startTime;
    video.playbackRate = 0.7;
    video.play().catch(() => {});
    const durMs = Math.max(0, (sub.endTime - sub.startTime) / 0.7 * 1000 + 80);
    slowReplayTimerRef.current = setTimeout(() => {
      if (videoRef.current) videoRef.current.playbackRate = prevRate;
      slowReplayTimerRef.current = null;
    }, durMs);
  }, [videoRef]);

  const handleReplayCurrent = useCallback(() => {
    const sub = currentSubRef.current;
    const video = videoRef.current;
    if (!sub || !video) return;
    if (slowReplayTimerRef.current) {
      clearTimeout(slowReplayTimerRef.current);
      slowReplayTimerRef.current = null;
    }
    video.playbackRate = 1;
    video.currentTime = sub.startTime;
    video.play().catch(() => {});
  }, [videoRef]);

  const handleSegmentLoopChange = useCallback((range: { startTime: number; endTime: number } | null) => {
    if (range) {
      // Mutual exclusion: cancel sentence loop when starting segment loop
      setLoopingSubId(null);
    }
    setSegmentLoopRange(range);
  }, [setLoopingSubId, setSegmentLoopRange]);

  const nudgeSubtitleOffset = useCallback((delta: number) => {
    setSubtitleOffsetDelta(prev => {
      const next = Math.round((prev + delta) * 100) / 100;
      return Math.max(-5, Math.min(5, next));
    });
    setOffsetStatus(null);
  }, []);

  const saveSubtitleOffset = useCallback(async () => {
    setOffsetSaving(true);
    setOffsetStatus(null);
    try {
      const token = localStorage.getItem('ve-session-token') || '';
      const res = await fetch('/api/subtitle-offset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ videoId: id, offsetS: subtitleOffsetDelta }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `保存失败: ${res.status}`);
      setOffsetStatus('已保存');
    } catch (e) {
      setOffsetStatus(e instanceof Error ? e.message : '保存失败');
    } finally {
      setOffsetSaving(false);
    }
  }, [id, subtitleOffsetDelta]);

  return (
    <div className="h-[100dvh] flex flex-col bg-background text-foreground overflow-hidden">
      <header className="py-2 px-3 sm:px-4 border-b border-border bg-background/95 backdrop-blur-sm z-40 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/"
            className="flex items-center gap-1.5 text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            <ChevronLeft className="h-5 w-5" />
            <span className="font-bold text-foreground hidden sm:inline">VibeEnglish</span>
          </Link>
          <h1 className="text-xs sm:text-sm font-medium text-muted-foreground truncate flex-1 text-center min-w-0 px-2">
            {title}
          </h1>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setBlindMode(!blindMode)}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors ${
                blindMode
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted'
              }`}
              title={blindMode ? '退出盲听模式' : '进入盲听模式'}
            >
              {blindMode ? <EarOff className="h-3.5 w-3.5" /> : <Ear className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{blindMode ? '盲听中' : '盲听'}</span>
            </button>
            <button
              onClick={() => setQuizOpen(true)}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors ${
                quizOpen
                  ? 'bg-blue-500 text-white'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted'
              }`}
              title="视频测试"
            >
              <Brain className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">测试</span>
            </button>
            <button
              onClick={() => setShadowSpeakOpen(true)}
              className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors ${
                shadowSpeakOpen
                  ? 'bg-violet-500 text-white'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted'
              }`}
              title="影子跟读"
            >
              <Mic className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">跟读</span>
            </button>
            <Link
              href={`/flashcards/${id}`}
              className="group px-3 py-1 rounded-full text-sm font-medium tracking-wide text-white bg-gradient-to-r from-indigo-500 to-violet-500 shadow-sm shadow-indigo-500/25 hover:shadow-md hover:shadow-indigo-500/30 hover:from-indigo-600 hover:to-violet-600 transition-all duration-200"
              title="闪卡复习"
            >
              闪卡
            </Link>
            {role !== 'admin' && (
              <Link href="/profile" className="flex items-center justify-center w-7 h-7 rounded-md bg-primary/10 text-primary hover:bg-primary/20 transition-colors" title="个人主页">
                <User className="h-3.5 w-3.5" />
              </Link>
            )}
            {isAdmin && (
              <div ref={offsetRef} className="relative">
                <button
                  onClick={() => { setShowOffsetPanel(!showOffsetPanel); setShowSettings(false); setShowHelp(false); }}
                  className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors ${
                    showOffsetPanel
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                  }`}
                  title="字幕校准"
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">校准</span>
                </button>
                {showOffsetPanel && (
                  <div className="absolute right-0 top-full mt-2 w-64 bg-popover border border-border rounded-lg shadow-xl z-50 p-3 space-y-2">
                    <div className="text-xs font-medium text-muted-foreground">字幕校准</div>
                    <div className="text-xs text-muted-foreground space-y-0.5">
                      <div>校准偏移：<span className="text-foreground font-mono">{subtitleOffsetDelta >= 0 ? '+' : ''}{subtitleOffsetDelta.toFixed(2)}s</span></div>
                      <div>总偏移（含基线 {DEFAULT_SUBTITLE_OFFSET_S}s）：<span className="text-foreground font-mono">{effectiveSubtitleOffset >= 0 ? '+' : ''}{effectiveSubtitleOffset.toFixed(2)}s</span></div>
                    </div>
                    <div className="flex items-center gap-1">
                      {[-0.1, -0.05, 0.05, 0.1].map(d => (
                        <button
                          key={d}
                          onClick={() => nudgeSubtitleOffset(d)}
                          className="flex-1 px-1 py-1 text-[11px] rounded bg-muted hover:bg-muted/70 transition-colors font-mono"
                        >
                          {d > 0 ? `+${d}` : d}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        onClick={() => { setSubtitleOffsetDelta(0); setOffsetStatus(null); }}
                        className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                      >
                        重置
                      </button>
                      <button
                        onClick={saveSubtitleOffset}
                        disabled={offsetSaving}
                        className="px-2 py-1 text-xs rounded bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
                      >
                        {offsetSaving ? '保存中…' : '保存'}
                      </button>
                    </div>
                    {offsetStatus && <div className="text-xs text-muted-foreground">{offsetStatus}</div>}
                  </div>
                )}
              </div>
            )}
            <ThemeToggle />
            <div ref={settingsRef} className="relative hidden sm:block">
              <button
                onClick={() => { setShowSettings(!showSettings); setShowHelp(false); }}
                className={`text-muted-foreground hover:text-foreground transition-colors ${showSettings ? 'text-foreground' : ''}`}
                title="设置"
              >
                <Settings className="h-4 w-4" />
              </button>
              {showSettings && (
                <div className="absolute right-0 top-full mt-2 w-56 bg-popover border border-border rounded-lg shadow-xl z-50 py-2">
                  <div className="px-3 py-1.5 text-xs font-medium text-muted-foreground">播放设置</div>
                  <div className="px-3 py-2 flex items-center justify-between">
                    <span className="text-sm">默认倍速</span>
                    <div className="flex items-center gap-0.5">
                      {[0.8, 1.0, 1.25, 1.5, 2.0].map(r => (
                        <button
                          key={r}
                          onClick={() => setDefaultSpeed(r)}
                          className={`px-1.5 py-0.5 text-[10px] rounded transition-colors ${
                            defaultSpeed === r ? 'bg-primary text-primary-foreground font-medium' : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                          }`}
                        >
                          {r}x
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="border-t border-border my-1" />
                  <div className="px-3 py-1.5 text-xs font-medium text-muted-foreground">字幕设置</div>
                  <button
                    onClick={() => setAutoScroll(!autoScroll)}
                    className="w-full px-3 py-2 flex items-center justify-between text-sm hover:bg-muted transition-colors"
                  >
                    <span>自动滚动</span>
                    <span className={`text-xs px-1.5 py-0.5 rounded ${autoScroll ? 'bg-green-500/10 text-green-600' : 'bg-muted text-muted-foreground'}`}>
                      {autoScroll ? '开' : '关'}
                    </span>
                  </button>
                  <button
                    onClick={() => setHighlightWords(!highlightWords)}
                    className="w-full px-3 py-2 flex items-center justify-between text-sm hover:bg-muted transition-colors"
                  >
                    <span>词性高亮</span>
                    <span className={`text-xs px-1.5 py-0.5 rounded ${highlightWords ? 'bg-green-500/10 text-green-600' : 'bg-muted text-muted-foreground'}`}>
                      {highlightWords ? '开' : '关'}
                    </span>
                  </button>
                  <div className="border-t border-border my-1" />
                  <Link
                    href="/vocab"
                    className="w-full px-3 py-2 flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    生词本
                  </Link>
                </div>
              )}
            </div>
            <button
              onClick={() => { setShowHelp(!showHelp); setShowSettings(false); }}
              className={`text-muted-foreground hover:text-foreground transition-colors hidden sm:block ${showHelp ? 'text-foreground' : ''}`}
              title="帮助"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {showHelp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onClick={() => setShowHelp(false)}
          onKeyDown={(e) => e.stopPropagation()}
          onKeyUp={(e) => e.stopPropagation()}
        >
          <div
            className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4 max-h-[80vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-4 border-b border-border">
              <h2 className="text-lg font-semibold">使用帮助</h2>
              <button onClick={() => setShowHelp(false)} className="text-muted-foreground hover:text-foreground transition-colors">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-4 space-y-5">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Keyboard className="h-4 w-4 text-primary" />
                  <h3 className="font-medium text-sm">快捷键</h3>
                </div>
                <div className="space-y-1.5 text-sm text-muted-foreground">
                  <div className="flex justify-between"><span>播放 / 暂停</span><kbd className="px-1.5 py-0.5 bg-muted rounded text-xs">Space</kbd></div>
                  <div className="flex justify-between"><span>后退 10 秒</span><kbd className="px-1.5 py-0.5 bg-muted rounded text-xs">←</kbd></div>
                  <div className="flex justify-between"><span>前进 10 秒</span><kbd className="px-1.5 py-0.5 bg-muted rounded text-xs">→</kbd></div>
                  <div className="flex justify-between"><span>静音切换</span><kbd className="px-1.5 py-0.5 bg-muted rounded text-xs">M</kbd></div>
                  <div className="flex justify-between"><span>全屏</span><kbd className="px-1.5 py-0.5 bg-muted rounded text-xs">F</kbd></div>
                </div>
              </div>
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Zap className="h-4 w-4 text-amber-500" />
                  <h3 className="font-medium text-sm">查词与生词本</h3>
                </div>
                <div className="space-y-1.5 text-sm text-muted-foreground">
                  <p>• 悬停或点击字幕中的<strong className="text-foreground">单词</strong>即可查看释义</p>
                  <p>• 点击「加入生词本」将单词保存，方便后续复习</p>
                  <p>• 高亮颜色的单词为重点词汇：🟢动词 🔵名词 🟡形容词 🟣副词</p>
                </div>
              </div>
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <MessageSquare className="h-4 w-4 text-blue-500" />
                  <h3 className="font-medium text-sm">字幕功能</h3>
                </div>
                <div className="space-y-1.5 text-sm text-muted-foreground">
                  <p>• 点击「中文」按钮切换中文翻译显示</p>
                  <p>• 点击「翻译字幕」使用 AI 翻译英文字幕</p>
                  <p>• 点击任意字幕行可跳转到对应时间点</p>
                  <p>• 点击「回到当前」恢复自动滚动到当前播放位置</p>
                </div>
              </div>
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <Lightbulb className="h-4 w-4 text-yellow-500" />
                  <h3 className="font-medium text-sm">学习技巧</h3>
                </div>
                <div className="space-y-1.5 text-sm text-muted-foreground">
                  <p>• 开启「盲听模式」锻炼听力，不看字幕理解内容</p>
                  <p>• 调整播放倍速，0.8x 适合精听，1.5x 适合泛听</p>
                  <p>• 在生词本中使用「今日复习」巩固记忆</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col lg:flex-row gap-0 lg:gap-4 overflow-y-auto overflow-x-hidden px-2 sm:px-4 py-2 sm:py-4">
        <div className={`shrink-0 transition-all duration-500 ${blindMode ? 'lg:flex-none lg:max-w-[1200px] mx-auto' : 'lg:flex-[3]'}`}>
          <VideoPlayer
            videoUrl={videoUrl}
            subtitles={subtitles}
            onTimeUpdate={handleTimeUpdate}
            onSeek={handleSeek}
            videoRef={videoRef}
            blindMode={blindMode}
            subtitleOffset={effectiveSubtitleOffset}
          />
          <div className="mt-1 sm:mt-3 px-1 hidden sm:block">
            <CurrentSubtitleCard
              subtitle={getSubtitleAtTime(subtitles, currentTime, effectiveSubtitleOffset)}
              zhText={(() => {
                const sub = getSubtitleAtTime(subtitles, currentTime, effectiveSubtitleOffset);
                return sub ? getZhText(sub) : null;
              })()}
              currentTime={currentTime}
              videoRef={videoRef}
              highlightWords={highlightWords}
              translating={translating}
              videoId={id}
              loopingSubId={loopingSubId}
              onToggleSentenceLoop={handleToggleCurrentSentenceLoop}
              segmentLoopRange={segmentLoopRange}
              onSegmentLoopChange={handleSegmentLoopChange}
              onSlowReplay={handleSlowReplayCurrent}
              onReplay={handleReplayCurrent}
            />
          </div>
        </div>

        {!blindMode && (
          <div className="lg:flex-[2] min-w-0 flex-1 min-h-0 overflow-hidden">
            <SubtitlePanel
              subtitles={subtitles}
              zhSubtitles={zhSubtitles}
              currentTime={currentTime}
              onSeek={handleSeek}
              videoId={id}
              videoTitle={title}
              onZhSubtitlesUpdate={setZhSubtitles}
              autoScroll={autoScroll}
              highlightWords={highlightWords}
              isAdmin={isAdmin}
              videoRef={videoRef}
              subtitleOffset={effectiveSubtitleOffset}
            />
          </div>
        )}
      </div>

      <VideoQuiz
        open={quizOpen}
        onClose={() => setQuizOpen(false)}
        videoId={id}
        videoTitle={title}
        videoUrl={videoUrl}
        subtitles={subtitles.map(s => ({ id: s.id, text: s.text, startTime: s.startTime, endTime: s.endTime }))}
        videoRef={videoRef}
      />

      <ShadowSpeak
        open={shadowSpeakOpen}
        onClose={() => setShadowSpeakOpen(false)}
        subtitles={subtitles}
        videoRef={videoRef}
        videoUrl={videoUrl}
        videoId={id}
        isAdmin={isAdmin}
      />
    </div>
  );
}
