'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { getVideoUrl } from '@/lib/video-cdn';
import { useVideoSourceWithFallback } from '@/lib/use-video-source';

interface Props {
  videoId: string;
  startTime: number;
  endTime?: number;
  autoPlay?: boolean;
}

export interface FlashcardAudioHandle {
  replay: () => void;
}

const FlashcardAudio = forwardRef<FlashcardAudioHandle, Props>(function FlashcardAudio(
  { videoId, startTime, endTime, autoPlay = true },
  ref,
) {
  const actualEnd = endTime ?? startTime + 4;
  const videoRef = useRef<HTMLVideoElement>(null);
  const { src: videoSource, advance: advanceSource } = useVideoSourceWithFallback(getVideoUrl(videoId));
  const [played, setPlayed] = useState(0);

  const replay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    try {
      v.currentTime = startTime;
      setPlayed(0);
      v.play().catch(() => { /* autoplay may be blocked */ });
    } catch { /* ignore */ }
  }, [startTime]);

  useImperativeHandle(ref, () => ({ replay }), [replay]);

  // 挂载 / 区间变化时，跳到 startTime，根据 autoPlay 决定播放
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const seek = () => {
      try {
        v.currentTime = startTime;
        setPlayed(0);
        if (autoPlay) v.play().catch(() => { /* ignore */ });
      } catch { /* ignore */ }
    };
    if (v.readyState >= 1) {
      seek();
    } else {
      v.addEventListener('loadedmetadata', seek, { once: true });
      return () => v.removeEventListener('loadedmetadata', seek);
    }
  }, [videoSource, startTime, autoPlay]);

  const handleTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    const cur = v.currentTime;
    setPlayed(Math.max(0, cur - startTime));
    if (cur >= actualEnd) {
      v.pause();
    }
  };

  const span = Math.max(0.001, actualEnd - startTime);
  const pct = Math.min(100, (played / span) * 100);

  return (
    <div className="rounded-lg border border-border px-3 py-2">
      <video
        ref={videoRef}
        src={videoSource}
        onTimeUpdate={handleTimeUpdate}
        onError={advanceSource}
        preload="metadata"
        playsInline
        className="sr-only" aria-hidden="true"
      />

      <div className="flex flex-col-reverse gap-2">
        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
          <div
            className="h-full bg-foreground/35"
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="flex items-center text-sm">
          <button
            type="button"
            onClick={replay}
            title="播放原声 (A)"
            className="inline-flex items-center gap-2 rounded-md px-2 py-1 hover:bg-muted"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            播放原声
          </button>
        </div>
      </div>
    </div>
  );
});

export default FlashcardAudio;
