// Groq Whisper 分片转录（超过 ASPH 每小时音频秒数限制的长视频）
// 用法: npx tsx scripts/whisper-transcribe-chunked.mjs <videoId> [--chunk=400]
//
// 与 whisper-transcribe.mjs 区别：
//   - 音频切成 chunk 秒片段逐段调用 API（强制 language=en）
//   - 遇到 429 / 413 rate_limit_exceeded 自动等待重试
//   - 合并词级时间戳（加片偏移），写回 data/whisper-raw/<id>.json 和 video.en.vtt

import fs from 'fs';
import path from 'path';
import { execFileSync, execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { ProxyAgent } from 'undici';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const CONTENT_DIR = path.join(PROJECT_ROOT, 'public', 'content');
const RAW_DIR = path.join(PROJECT_ROOT, 'data', 'whisper-raw');
const BIN_FFMPEG = path.join(PROJECT_ROOT, 'bin', 'ffmpeg.exe');
const TMP_DIR = path.join(PROJECT_ROOT, 'data', 'whisper-tmp');

const GROQ_API = 'https://api.groq.com/openai/v1/audio/transcriptions';
const MODEL = 'whisper-large-v3';
const MAX_ATTEMPTS = 180;

function loadEnv() {
  const envPath = path.join(PROJECT_ROOT, '.env.local');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf-8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i === -1) continue;
    const k = t.slice(0, i).trim();
    const v = t.slice(i + 1).trim();
    if (!process.env[k]) process.env[k] = v;
  }
}

function loadProxy() {
  const proxyPath = path.join(PROJECT_ROOT, 'proxy_config.json');
  if (fs.existsSync(proxyPath)) {
    try { return JSON.parse(fs.readFileSync(proxyPath, 'utf-8')).proxy || null; } catch { return null; }
  }
  return null;
}

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function probeDuration(file) {
  // ffmpeg -i 会把 Duration 打到 stderr 然后以非 0 退出
  try {
    execFileSync(BIN_FFMPEG, ['-i', file], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 30_000 });
  } catch (e) {
    const stderr = e.stderr?.toString() || '';
    const m = stderr.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
    if (m) return parseInt(m[1]) * 3600 + parseInt(m[2]) * 60 + parseFloat(m[3]);
  }
  throw new Error(`无法获取音频时长: ${file}`);
}

function parseRetryWaitMs(errText) {
  const m = errText.match(/try again in (?:(\d+)m)?(\d+(?:\.\d+)?)s/);
  if (m) return ((parseInt(m[1]) || 0) * 60 + (parseFloat(m[2]) || 0)) * 1000 + 3000;
  return null;
}

async function transcribeChunk(audioPath, videoId, chunkIdx, apiKey, proxy) {
  const fetchOptions = {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(180_000),
  };
  if (proxy) fetchOptions.dispatcher = new ProxyAgent(proxy);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const formData = new FormData();
    formData.append('file', new Blob([new Uint8Array(fs.readFileSync(audioPath))], { type: 'audio/mp3' }), `${videoId}-${chunkIdx}.mp3`);
    formData.append('model', MODEL);
    formData.append('language', 'en');
    formData.append('response_format', 'verbose_json');
    formData.append('timestamp_granularities[]', 'word');
    fetchOptions.body = formData;
    fetchOptions.signal = AbortSignal.timeout(180_000);

    const resp = await fetch(GROQ_API, fetchOptions);
    if (resp.ok) return resp.json();

    const errText = await resp.text();
    if (resp.status === 429 || resp.status === 413 || resp.status >= 500) {
      const waitMs = parseRetryWaitMs(errText) ?? 60_000;
      console.log(`[chunk ${chunkIdx}] ${resp.status} 限流/错误，等待 ${Math.round(waitMs / 1000)}s 重试 (attempt ${attempt}/${MAX_ATTEMPTS})`);
      await sleep(waitMs);
      continue;
    }
    throw new Error(`API 错误 ${resp.status}: ${errText.slice(0, 300)}`);
  }
  throw new Error(`chunk ${chunkIdx} 重试 ${MAX_ATTEMPTS} 次仍失败`);
}

async function main() {
  const args = process.argv.slice(2);
  const videoId = args.find(a => !a.startsWith('--'));
  const chunkArg = args.find(a => a.startsWith('--chunk='));
  const CHUNK_SEC = chunkArg ? parseInt(chunkArg.split('=')[1]) : 400;

  if (!videoId) {
    console.error('用法: npx tsx scripts/whisper-transcribe-chunked.mjs <videoId> [--chunk=400]');
    process.exit(1);
  }

  loadEnv();
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) { console.error('[whisper] GROQ_API_KEY 未配置'); process.exit(1); }

  const videoDir = path.join(CONTENT_DIR, videoId);
  const videoPath = path.join(videoDir, 'video.mp4');
  if (!fs.existsSync(videoPath)) { console.error(`[whisper] 视频不存在: ${videoPath}`); process.exit(1); }

  ensureDir(RAW_DIR);
  ensureDir(TMP_DIR);
  const proxy = loadProxy();

  // 提取完整音频（64k 单声道 16k）
  const fullAudio = path.join(TMP_DIR, `${videoId}.full.mp3`);
  console.log(`[whisper] 提取音频: ${videoId}`);
  execSync(
    `"${BIN_FFMPEG}" -i "${videoPath}" -f mp3 -vn -acodec libmp3lame -ac 1 -ar 16000 -b:a 64k "${fullAudio}" -y`,
    { stdio: 'pipe', timeout: 600_000 }
  );
  const totalDuration = probeDuration(fullAudio);
  const chunkCount = Math.ceil(totalDuration / CHUNK_SEC);
  console.log(`[whisper] 时长 ${totalDuration.toFixed(1)}s，分 ${chunkCount} 片（每片 ${CHUNK_SEC}s），强制 language=en`);

  const mergedWords = [];
  const textParts = [];

  for (let i = 0; i < chunkCount; i++) {
    const offset = i * CHUNK_SEC;
    const dur = Math.min(CHUNK_SEC, totalDuration - offset);
    const chunkPath = path.join(TMP_DIR, `${videoId}.chunk${i}.mp3`);
    execSync(
      `"${BIN_FFMPEG}" -ss ${offset} -i "${fullAudio}" -t ${dur.toFixed(3)} -ac 1 -ar 16000 -c:a libmp3lame -b:a 64k "${chunkPath}" -y`,
      { stdio: 'pipe', timeout: 300_000 }
    );
    console.log(`[whisper] chunk ${i + 1}/${chunkCount} (offset ${offset}s, ${dur.toFixed(0)}s) 调用 Groq...`);
    const data = await transcribeChunk(chunkPath, videoId, i, apiKey, proxy);
    for (const w of data.words || []) {
      mergedWords.push({ word: w.word, start: w.start + offset, end: w.end + offset });
    }
    if (data.text) textParts.push(data.text.trim());
    console.log(`[whisper] chunk ${i + 1}/${chunkCount} 完成: ${data.words?.length || 0} 词`);
    try { fs.unlinkSync(chunkPath); } catch {}
  }

  const mergedText = textParts.join(' ').replace(/\s+/g, ' ').trim();
  const rawData = {
    task: 'transcribe',
    language: 'en',
    duration: totalDuration,
    text: mergedText,
    words: mergedWords,
  };
  const rawPath = path.join(RAW_DIR, `${videoId}.json`);
  fs.writeFileSync(rawPath, JSON.stringify(rawData, null, 2));
  console.log(`[whisper] 原始 JSON → ${rawPath} (${mergedWords.length} 词)`);

  // 标点恢复 + 构建 VTT
  const { restorePunctuation } = await import('../lib/whisper-punctuate.js');
  const { buildVttFromWhisper, buildVttFromWords } = await import('../lib/whisper-vtt-builder.js');
  const restoredText = await restorePunctuation(mergedText, process.env.DEEPSEEK_API_KEY);
  const vtt = restoredText && restoredText !== mergedText
    ? buildVttFromWhisper(restoredText, mergedWords)
    : buildVttFromWords(mergedWords);
  if (!vtt) { console.error('[whisper] 构建 VTT 失败'); process.exit(1); }

  const enVttPath = path.join(videoDir, 'video.en.vtt');
  const bakPath = path.join(videoDir, 'video.en.vtt.old');
  if (!fs.existsSync(bakPath) && fs.existsSync(enVttPath)) {
    fs.copyFileSync(enVttPath, bakPath);
    console.log(`[whisper] 备份 → ${bakPath}`);
  }
  fs.writeFileSync(enVttPath, vtt);
  console.log(`[whisper] VTT → ${enVttPath} (${vtt.length} bytes)`);

  try { fs.unlinkSync(fullAudio); } catch {}
  console.log('[whisper] 完成');
}

main().catch(err => { console.error('[whisper]', err); process.exit(1); });
