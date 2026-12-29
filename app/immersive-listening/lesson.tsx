'use client';

import Link from 'next/link';
import { ArrowLeft, ArrowRight, Pause, Play, RotateCcw } from 'lucide-react';
import type { CSSProperties } from 'react';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { Clip, ListeningEpisode } from './episode';
import type { Judgment, ListeningLesson } from './lessons';
import styles from './lesson.module.css';

type Stage = 'first' | 'clue' | 'reveal' | 'repeat' | 'transfer' | 'result';
type Answers = { first: string; repeat: string; transfer: string };
type Session = { stage: Stage; answers: Answers; firstJudgment?: Judgment; revisedJudgment?: Judgment; transferJudgment?: Judgment };
const stages: Stage[] = ['first', 'clue', 'reveal', 'repeat', 'transfer', 'result'];
const empty: Session = { stage: 'first', answers: { first: '', repeat: '', transfer: '' } };
const titles: Pick<Record<Stage, string>, 'repeat' | 'transfer' | 'result'> = {
  repeat: '再听一遍原来的片段',
  transfer: '换一个场景，听她怎么说',
  result: '现在，你听到了什么？',
};

const colors = ['#ead4a6', '#94a99b', '#c9aed4', '#e6ac92', '#f2e7ce'];

function PaperBurst() {
  return (
    <span className={styles.confetti} aria-hidden="true">
      {Array.from({ length: 24 }, (_, i) => {
        const angle = (i * 137.5 * Math.PI) / 180;
        const distance = 40 + (i * 29 % 112);
        return <i key={i} style={{
          '--dx': Math.cos(angle) * distance + 'px',
          '--dy': (-42 + Math.sin(angle) * distance) + 'px',
          '--turn': (i % 2 ? -1 : 1) * (95 + i * 25) + 'deg',
          '--delay': (i % 5) * 15 + 'ms',
          '--tint': colors[i % colors.length],
        } as CSSProperties} />;
      })}
    </span>
  );
}

function ListeningDecision({ legend, options, selected, onSelect, celebrate, evidence, correction }: {
  legend: string;
  options: Record<Judgment, string>;
  selected: Judgment | null;
  onSelect: (value: Judgment) => void;
  celebrate: boolean;
  evidence: React.ReactNode;
  correction: string;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-base font-medium text-[#eee7d8]">{legend}</legend>
      <div className="mt-3 flex flex-wrap gap-2">
        {(['already', 'after'] as const).map(value => (
          <span key={value} className="relative inline-flex">
            <button type="button" aria-pressed={selected === value} onClick={() => onSelect(value)} className="relative z-[1] min-h-11 rounded-sm border border-white/20 px-3 text-sm transition-colors hover:border-[#e2bd77]/65 hover:bg-white/5 aria-pressed:border-[#e2bd77] aria-pressed:bg-[#e2bd77]/10 aria-pressed:text-[#f4d5a0]">
              {options[value]}
            </button>
            {value === 'after' && celebrate && <PaperBurst />}
          </span>
        ))}
      </div>
      {selected && <div role="status" className={styles.feedback + ' mt-3 border-l border-[#d5ba87]/55 pl-3 text-sm leading-relaxed text-[#e9e4d6]'}>
        {selected === 'after' ? <p className="text-[#f0cf93]">听对了。</p> : <p className="text-[#f0cf93]">{correction}</p>}
        {evidence}
      </div>}
    </fieldset>
  );
}

type Slice = { start: number; end: number; index?: number };
type Player = { playSlice: (slice: Slice) => void };

function Waveform({ peaks, progress }: { peaks: number[]; progress: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const paint = () => {
      const context = canvas.getContext('2d');
      if (!context) return;
      const { width, height } = canvas.getBoundingClientRect();
      if (!width || !height) return;
      const scale = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * scale)) canvas.width = Math.round(width * scale);
      if (canvas.height !== Math.round(height * scale)) canvas.height = Math.round(height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, width, height);
      const center = height / 2;
      const points = [0, ...peaks, 0];
      const spacing = width / (points.length - 1);
      const render = (color: string) => {
        context.fillStyle = color;
        for (const side of [-1, 1]) {
          context.beginPath();
          context.moveTo(0, center);
          for (let i = 1; i < points.length - 1; i++) {
            context.quadraticCurveTo(i * spacing, center + side * points[i] * center * .73, (i + .5) * spacing, center + side * (points[i] + points[i + 1]) * center * .365);
          }
          context.lineTo(width, center);
          context.closePath();
          context.fill();
        }
      };
      render('#59635c');
      if (progress > 0) {
        context.save();
        context.beginPath();
        context.rect(0, 0, width * progress, height);
        context.clip();
        render('#d5ba87');
        context.restore();
        context.fillStyle = '#eee2cd';
        context.fillRect(Math.min(width - 1, width * progress), 4, 1, height - 8);
      }
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [peaks, progress]);
  return <canvas ref={ref} aria-hidden="true" className="block h-8 w-full" />;
}

const StagePlayer = forwardRef<Player, {
  clip: Clip;
  source: ListeningEpisode['media']['trail'];
  normalOnly: boolean;
  minimal: boolean;
  startLabel?: string;
  compact: boolean;
  initialSlice?: Slice;
  onTime: (value: number) => void;
  onComplete: (sliceIndex?: number) => void;
}>(function StagePlayer({ clip, source, normalOnly, minimal, startLabel = '播放原声', compact, initialSlice, onTime, onComplete }, handle) {
  const ref = useRef<HTMLVideoElement>(null);
  const started = useRef(false);
  const selection = useRef<Slice | null>(initialSlice ?? null);
  const [speed, setSpeed] = useState<0.75 | 1>(1);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle');
  const [time, setTime] = useState(initialSlice?.start ?? clip.startTime);
  const media = source;
  const offset = media.origin;
  const progress = Math.min(1, Math.max(0, (time - clip.startTime) / (clip.endTime - clip.startTime)));

  const syncTime = useCallback(() => {
    const media = ref.current;
    if (!media || !started.current) return;
    const end = selection.current?.end ?? clip.endTime;
    const current = Math.max(clip.startTime, Math.min(media.currentTime + offset, end));
    setTime(current);
    onTime(Math.min(current, end - .025));
    if (media.currentTime + offset >= end) {
      started.current = false;
      media.pause();
      media.currentTime = end - offset;
      onComplete(selection.current?.index);
    }
  }, [clip, offset, onComplete, onTime]);

  useEffect(() => {
    if (phase !== 'playing') return;
    let frame = 0;
    function tick() {
      syncTime();
      if (started.current) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase, syncTime]);

  const play = useCallback((restart: boolean, slice?: Slice) => {
    const media = ref.current;
    if (!media) return;
    if (!restart && (phase === 'playing' || phase === 'loading')) {
      started.current = false;
      media.pause();
      setPhase('idle');
      return;
    }
    if (restart) selection.current = slice ?? null;
    const start = selection.current?.start ?? clip.startTime;
    const end = selection.current?.end ?? clip.endTime;
    if (media.error) media.load();
    if (media.readyState >= 1 && (restart || media.currentTime + offset < start || media.currentTime + offset >= end - .025)) {
      media.currentTime = start - offset;
      setTime(start);
      onTime(start);
    }
    media.playbackRate = normalOnly ? 1 : speed;
    media.preservesPitch = true;
    started.current = true;
    setPhase(media.paused ? 'loading' : 'playing');
    media.play().catch(() => {
      if (!started.current) return;
      started.current = false;
      setPhase('error');
    });
  }, [clip, normalOnly, offset, onTime, phase, speed]);

  useImperativeHandle(handle, () => ({ playSlice: slice => play(true, slice) }), [play]);

  const changeSpeed = (value: 0.75 | 1) => {
    setSpeed(value);
    if (ref.current) ref.current.playbackRate = value;
  };
  const rangeStart = selection.current?.start ?? clip.startTime;
  const rangeEnd = selection.current?.end ?? clip.endTime;

  return (
    <div>
      <div
        data-playing={phase === 'playing'}
        data-clue-frame={compact || undefined}
        className={(compact ? styles.clueFilmstrip : '') + ' relative mx-auto overflow-hidden rounded-md border border-white/10 bg-[#080b09]'}
        style={compact ? { backgroundImage: 'url(' + media.poster + ')' } : undefined}
      >
        <video
          ref={ref}
          src={media.src}
          poster={media.poster}
          className={compact ? styles.clueMedia : "aspect-video max-h-[37svh] w-full object-contain sm:max-h-[47svh]"}
          playsInline
          preload="metadata"
          aria-label="当前原声视频"
          onLoadedMetadata={() => {
            const media = ref.current;
            if (media) media.currentTime = (selection.current?.start ?? clip.startTime) - offset;
          }}
          onPlaying={() => setPhase('playing')}
          onTimeUpdate={syncTime}
          onWaiting={() => { if (started.current) setPhase('loading'); }}
          onPause={() => setPhase(value => value === 'error' ? value : 'idle')}
          onEnded={() => {
            if (!started.current) return;
            started.current = false;
            setTime(clip.endTime);
            onTime(clip.endTime);
            onComplete(selection.current?.index);
          }}
          onError={() => { started.current = false; setPhase('error'); }}
        />
        {!compact && <div className={styles.playheadRail} aria-hidden="true"><span style={{ width: (progress * 100) + '%' }} /></div>}
      </div>
      <div className="mt-2 flex min-h-11 items-center gap-3 sm:gap-4">
        <button type="button" onClick={() => play(false)} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-sm pr-2 text-sm text-[#eee7d8] hover:text-[#ffdc98]">
          {phase === 'playing' ? <Pause size={16} /> : <Play size={16} />}
          {phase === 'playing' ? '暂停' : phase === 'loading' ? '取消加载' : phase === 'error' ? '重试播放' : time >= rangeEnd - .025 ? '重播原声' : time > rangeStart + .08 ? '继续播放' : startLabel}
        </button>
        <div className="min-w-0 flex-1">{compact && <Waveform peaks={clip.waveform} progress={progress} />}</div>
        {!minimal && <button type="button" onClick={() => play(true)} aria-label="从头重播整段" title="从头重播整段" className="grid h-11 w-10 shrink-0 place-items-center text-[#d4cbb7] hover:bg-white/10"><RotateCcw size={16} /></button>}
        <div className="flex min-h-11 items-center justify-end text-xs text-[#c6c9b9]">
        {normalOnly ? <span>原速复听 · 1×</span> : (
          <div role="group" aria-label="播放语速" className="flex gap-1">
            <button type="button" aria-pressed={speed === 1} onClick={() => changeSpeed(1)} className="min-h-11 rounded-sm px-2.5 hover:text-white aria-pressed:text-[#e6c99a]">原速 1×</button>
            <button type="button" aria-pressed={speed === .75} onClick={() => changeSpeed(.75)} className="min-h-11 rounded-sm px-2.5 hover:text-white aria-pressed:text-[#e6c99a]">慢速 0.75×</button>
          </div>
        )}
      </div>
      </div>
      {phase === 'error' && <p role="status" className="mt-1 text-sm text-[#e9bd8b]">原声暂时没能播放，可以点「重试播放」。</p>}
    </div>
  );
});

export default function ImmersiveLesson({ account, lesson }: { account: string; lesson: ListeningLesson }) {
  const { episode } = lesson;
  const focusSlice = { start: episode.clips.focus.startTime, end: episode.clips.focus.endTime };
  const arcs = [
    { label: lesson.openingScene, steps: ['first'] },
    { label: '发现线索', steps: ['clue'] },
    { label: '回到原声', steps: ['reveal', 'repeat'] },
    { label: '换个场景', steps: ['transfer', 'result'] },
  ];
  const storageKey = 've-immersive:' + account + ':' + episode.id;
  const [session, setSession] = useState<Session>(empty);
  const [ready, setReady] = useState(false);
  const [heard, setHeard] = useState(false);
  const [clock, setClock] = useState(-1);
  const [draft, setDraft] = useState('');
  const [transferJudgment, setTransferJudgment] = useState<Judgment | null>(null);
  const [spark, setSpark] = useState(false);
  const celebrated = useRef(new Set<Stage>());
  const [clueOpen, setClueOpen] = useState(false);
  const [clueGuess, setClueGuess] = useState('');
  const player = useRef<Player>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const notes = useRef<HTMLTextAreaElement>(null);
  const stage = session.stage;
  const activeArc = arcs.findIndex(arc => arc.steps.includes(stage));
  const title = stage === 'first' || stage === 'clue' ? episode.hook : stage === 'reveal' ? lesson.revealTitle : titles[stage];
  const transferSelection = transferJudgment ?? session.transferJudgment ?? null;
  const finishPlayback = useCallback(() => setHeard(true), []);
  const media = stage === 'first' || stage === 'repeat' ? episode.clips.opening
    : stage === 'clue' ? episode.clips.sentence
    : stage === 'reveal' ? episode.clips.reveal
    : stage === 'transfer' ? episode.clips.transfer : null;
  const responseStage = stage === 'first' || stage === 'repeat' || stage === 'transfer' ? stage : null;
  const noteText = stage === 'transfer' && session.transferJudgment ? session.answers.transfer : draft;
  useEffect(() => {
    const field = notes.current;
    if (!field) return;
    const size = () => {
      field.style.height = '0px';
      field.style.height = Math.max(44, field.scrollHeight + 1) + 'px';
    };
    size();
    window.addEventListener('resize', size);
    return () => window.removeEventListener('resize', size);
  }, [noteText, ready, stage]);

  const canAdvance = stage === 'clue' ? Boolean(session.revisedJudgment)
    : stage === 'transfer' ? heard && transferSelection !== null : heard;


  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw) as Session;
        if (stages.includes(saved.stage) && ['first', 'repeat', 'transfer'].every(key => typeof saved.answers?.[key as keyof Answers] === 'string')) {
          setSession(saved);
        }
      }
    } catch { /* private browsing can block persistence */ }
    setReady(true);
  }, [storageKey]);

  useEffect(() => {
    if (!ready) return;
    try { localStorage.setItem(storageKey, JSON.stringify(session)); }
    catch { /* the current session remains usable */ }
  }, [ready, session, storageKey]);

  const choose = (value: Judgment, apply: (value: Judgment) => void) => {
    apply(value);
    if (value === 'after' && !celebrated.current.has(stage)) {
      celebrated.current.add(stage);
      setSpark(true);
    }
  };

  const go = (next: Stage, firstJudgment?: Judgment) => {
    setSpark(false);
    setSession(current => ({
      ...current,
      stage: next,
      firstJudgment: firstJudgment ?? current.firstJudgment,
      answers: responseStage && !(responseStage === 'transfer' && current.transferJudgment) ? { ...current.answers, [responseStage]: draft } : current.answers,
    }));
    setDraft('');
    setClock(-1);
    setHeard(false);
    requestAnimationFrame(() => heading.current?.focus());
  };

  const restart = () => {
    setSession(empty);
    setDraft('');
    setClock(-1);
    setHeard(false);
    setTransferJudgment(null);
    setSpark(false);
    celebrated.current.clear();
    setClueOpen(false);
    setClueGuess('');
    requestAnimationFrame(() => heading.current?.focus());
  };

  if (!ready) return <div className="min-h-screen bg-[#171c18]" />;

  return (
    <main className="min-h-[100svh] bg-[#171c18] text-[#f2ede2]">
      <div className="mx-auto max-w-[830px] px-5 pb-10 pt-5 sm:px-9 sm:pt-8">
        <div className="flex items-center justify-between gap-4">
          <Link href="/immersive-listening" className="inline-flex items-center gap-1.5 text-sm text-[#c6c9b9] hover:text-white"><ArrowLeft size={15} />返回沉浸听力</Link>
          {stage !== 'first' && <span className="text-xs text-[#c6c9b9]">沉浸听力</span>}
        </div>

        {stage !== 'first' && <ol aria-label="故事进度" className="mt-6 grid grid-cols-4 gap-2 sm:mt-8">
          {arcs.map((arc, i) => <li key={arc.label} aria-current={i === activeArc ? 'step' : undefined} className="min-w-0">
            <span className={styles.chapterLine} data-filled={i <= activeArc} aria-hidden="true" />
            <span className={i === activeArc ? 'mt-1.5 block text-[11px] text-[#e2bd77]' : 'mt-1.5 block text-[11px] text-[#adb3a4]'}>{arc.label}</span>
          </li>)}
        </ol>}

        <header key={'heading-' + stage} className={styles.arrive + (stage === 'clue' ? ' mb-2 mt-4 sm:mt-5' : ' mb-4 mt-6 sm:mb-6 sm:mt-7')}>
          {stage === 'transfer' && <p className="mb-2 text-sm text-[#e2bd77]">{lesson.transferScene}</p>}
          <h1 ref={heading} tabIndex={-1} className={stage === 'clue' ? "text-sm text-[#c7cbbb] outline-none" : "text-balance font-serif text-3xl leading-tight outline-none sm:text-5xl"}>{title}</h1>
        </header>

        {media && <StagePlayer key={stage} ref={player} clip={media} source={stage === 'transfer' ? episode.media.kitchen : episode.media.trail} normalOnly={stage === 'repeat'} minimal={stage === 'first' || stage === 'repeat'} startLabel={stage === 'first' ? '听原声' : undefined} compact={stage === 'clue'} initialSlice={stage === 'clue' ? focusSlice : undefined} onTime={setClock} onComplete={finishPlayback} />}

        <div key={'interaction-' + stage} className={styles.arrive + " mt-4 sm:mt-5"}>
          {responseStage && (
            <div className="max-w-[32rem]">
              {stage === 'first' && (
                <div className="mb-2 space-y-1">
                  <p id="listening-note-method" className="text-sm leading-relaxed text-[#c7cbbb]">
                    只记卡住的几个音。觉得两个词在这里分开，就加「｜」。拿不准就加「?」。
                  </p>
                  <details className="text-xs leading-relaxed text-[#b8beaf]">
                    <summary className="w-fit cursor-pointer py-1 text-[#e2bd77] hover:text-[#ffdc98]">看一个例子</summary>
                    <p className="max-w-sm pb-1">
                      听起来像 <span lang="en" className="whitespace-nowrap">a｜name?</span>，就先这样记。若揭晓后发现是 <span lang="en" className="whitespace-nowrap">an｜aim</span>，再听时只找那个移了一位的 <span lang="en">n</span>。
                    </p>
                  </details>
                </div>
              )}
              <textarea
                aria-label="听力笔记"
                aria-describedby={stage === 'first' ? 'listening-note-method' : undefined}
                ref={notes}
                key={responseStage}
                rows={1}
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                value={noteText}
                readOnly={stage === 'transfer' && Boolean(session.transferJudgment)}
                maxLength={1200}
                onChange={event => setDraft(event.target.value)}
                placeholder={stage === 'repeat' ? '这次你在哪里断开？' : stage === 'first' ? '拼不出单词也可以按声音写' : '随手记…'}
                className={styles.notepad + " block min-h-11 w-full max-w-[32rem] resize-none overflow-hidden px-0 py-2 text-base leading-relaxed text-[#f2ede2] placeholder:text-[#a8afa2] focus:outline-none"}
              />
            </div>
          )}

          {stage === 'first' && heard && (
            <fieldset className={styles.feedback + ' mt-5'}>
              <legend className="text-sm text-[#e9e4d6]">{lesson.openingQuestion}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {(['already', 'after'] as const).map(value => (
                  <button key={value} type="button" onClick={() => go('clue', value)} className="min-h-11 rounded-sm border border-white/20 px-3 text-sm hover:border-[#e2bd77] hover:text-[#ffdc98]">{lesson.openingChoices[value]}</button>
                ))}
              </div>
            </fieldset>
          )}

          {stage === 'clue' && (
            <div className="space-y-4">
              <p lang="en" className="font-serif text-3xl leading-tight sm:text-5xl">
                {episode.wordTimestamps.map((word, i) => (
                  <span key={word.text} className={(clock >= word.at && clock < (episode.wordTimestamps[i + 1]?.at ?? episode.clips.focus.endTime) ? 'text-[#ffdc98]' : 'text-[#f2ede2]') + (word.text === lesson.clueWord ? ' border-b border-[#e2bd77]' : '')}>
                    {i > 0 ? ' ' : ''}{word.text === lesson.clueWord && !clueOpen ? '···' : word.text}
                  </span>
                ))}
              </p>
              {!clueOpen ? (
                <div className="flex flex-wrap gap-3">
                  <input aria-label="中间听到的词" value={clueGuess} maxLength={100} spellCheck={false} autoComplete="off" onChange={event => setClueGuess(event.target.value)} placeholder="中间听到什么？" className={styles.notepad + ' min-h-11 min-w-0 flex-[1_1_16rem] text-base placeholder:text-[#a8afa2] focus:outline-none'} />
                  {heard && <button type="button" onClick={() => setClueOpen(true)} className="min-h-11 rounded-sm border border-[#d5ba87]/50 px-3 text-sm text-[#eed2a0] hover:bg-white/10">揭开这个词</button>}
                </div>
              ) : (
                <>
                  <div className={styles.feedback}>
                    <div lang="en" aria-label="分段原声" className="flex flex-wrap gap-x-3 gap-y-1 font-serif text-lg leading-relaxed sm:text-2xl">
                      {episode.chunks.map((chunk, index) => (
                        <button key={chunk.at} type="button" onClick={() => player.current?.playSlice({ start: chunk.at, end: chunk.until, index })} data-current={clock >= chunk.at && clock < chunk.until} className={styles.phrase + " min-h-11 border-b border-white/20 text-left"}>{chunk.text.trim()}</button>
                      ))}
                    </div>
                  </div>
                  {session.firstJudgment && <p className="text-sm text-[#c7cbbb]">刚才你选了「{lesson.openingChoices[session.firstJudgment]}」。</p>}
                  <ListeningDecision
                    legend="现在你怎么判断？"
                    options={lesson.openingChoices}
                    selected={session.revisedJudgment ?? null}
                    onSelect={value => choose(value, judgment => setSession(current => ({ ...current, revisedJudgment: judgment })))}
                    celebrate={spark}
                    correction={lesson.clueCorrection}
                    evidence={<p className="mt-1"><span lang="en" className="text-[#f0cf93]">{lesson.clueQuote}</span><br />{lesson.clueEvidence}</p>}
                  />
                </>
              )}
            </div>
          )}

          {stage === 'reveal' && (heard
            ? <div className={styles.feedback + ' space-y-2'}>
                <p className="leading-relaxed text-[#eee7d8]"><span lang="en" className="text-[#ffdc98]">{lesson.revealQuote}</span><br />{lesson.revealEvidence}</p>
                {session.answers.first && <p className="break-words text-sm text-[#c7cbbb]">第一次你记的是「{session.answers.first}」。复听时回到你标出的那一处。</p>}
              </div>
            : null)}

          {stage === 'transfer' && heard && (
            <div className="mt-5">
              <ListeningDecision
                legend={lesson.transferQuestion}
                options={lesson.transferChoices}
                selected={transferSelection}
                onSelect={value => {
                  setSession(current => current.transferJudgment ? current : { ...current, transferJudgment: value, answers: { ...current.answers, transfer: draft } });
                  choose(value, setTransferJudgment);
                }}
                celebrate={spark}
                correction={lesson.transferCorrection}
                evidence={<p className="mt-1"><span lang="en" className="text-[#f0cf93]">{episode.transferTranscript}</span><br />{lesson.transferEvidence}</p>}
              />
            </div>
          )}

          {stage === 'result' && (
            <div className="space-y-6 text-[#eee7d8]">
              {session.firstJudgment && session.revisedJudgment && (
                <section aria-label="情境判断" className="grid gap-4 border-y border-white/15 py-4 sm:grid-cols-2">
                  <div><h2 className="text-xs text-[#c7cbbb]">第一次判断</h2><p className="mt-1 text-lg">{lesson.openingChoices[session.firstJudgment]}</p></div>
                  <div><h2 className="text-xs text-[#c7cbbb]">听完线索</h2><p className={'mt-1 text-lg ' + (session.firstJudgment !== session.revisedJudgment ? 'text-[#e2bd77]' : '')}>{lesson.openingChoices[session.revisedJudgment]}</p></div>
                </section>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <div><h2 className="text-sm text-[#e2bd77]">第一次</h2><p className="mt-2 whitespace-pre-wrap break-words">{session.answers.first || '（留空）'}</p></div>
                <div><h2 className="text-sm text-[#e2bd77]">无提示复听</h2><p className="mt-2 whitespace-pre-wrap break-words">{session.answers.repeat || '（留空）'}</p></div>
              </div>
              <div><h2 className="text-sm text-[#e2bd77]">首段原声</h2><p lang="en" className="mt-2 font-serif text-xl leading-relaxed">{episode.openingTranscript}</p></div>
              <div><h2 className="text-sm text-[#e2bd77]">新场景首答</h2>{session.transferJudgment && <p className="mt-2 text-sm text-[#c7cbbb]">你的判断：{lesson.transferChoices[session.transferJudgment]}</p>}<p className="mt-2 whitespace-pre-wrap break-words">{session.answers.transfer || '（留空）'}</p><p lang="en" className="mt-2 font-serif text-xl">{episode.transferTranscript}</p><p className="mt-2 text-sm text-[#c7cbbb]">{lesson.transferEvidence}</p></div>
              <button type="button" onClick={restart} className="min-h-11 rounded-sm border border-white/25 px-4 hover:bg-white/10">重新体验</button>
            </div>
          )}

          {stage !== 'result' && stage !== 'first' && canAdvance && (
            <div className="mt-5 flex items-center justify-end">
              <button
                type="button"
                onClick={() => go(stages[stages.indexOf(stage) + 1])}
                className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-sm bg-[#e2bd77] px-4 text-sm font-semibold text-[#211a12] hover:bg-[#ffdb93] disabled:bg-[#383e35] disabled:text-[#bec2af]"
              >
                {stage === 'clue' ? '回到故事' : stage === 'reveal' ? '收起提示，再听一次' : stage === 'repeat' ? '进入新情境' : stage === 'transfer' ? '看我的复盘' : '继续'}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        {stage === 'result' && <footer className="mt-10 flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#c7cbbb]">
          {episode.sources.map(source => <Link key={source.videoId} href={'/' + source.videoId} prefetch={false} className="underline underline-offset-4 hover:text-[#f0cf93]">{source.label}原片</Link>)}
        </footer>}
      </div>
    </main>
  );
}
