#!/usr/bin/env node
// 用法: node scripts/set-subtitle-offset.mjs <videoId> <offsetS>
// offsetS 为校准偏移（秒，正=延后，负=提前），叠加在全局基线 0.25s 之上；0 表示清除。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_DIR = path.join(ROOT, 'public', 'content');
const MAX_OFFSET_S = 5;

const [videoId, offsetArg] = process.argv.slice(2);
if (!videoId || offsetArg === undefined) {
  console.error('用法: node scripts/set-subtitle-offset.mjs <videoId> <offsetS>');
  process.exit(1);
}
if (!/^[a-zA-Z0-9_-]+$/.test(videoId)) {
  console.error('无效的 videoId');
  process.exit(1);
}
const offsetS = Number(offsetArg);
if (!isFinite(offsetS) || Math.abs(offsetS) > MAX_OFFSET_S) {
  console.error(`offsetS 必须是 ±${MAX_OFFSET_S} 秒内的数字`);
  process.exit(1);
}

const metaPath = path.join(CONTENT_DIR, videoId, 'meta.json');
if (!fs.existsSync(metaPath)) {
  console.error('找不到 meta.json:', metaPath);
  process.exit(1);
}

const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
const rounded = Math.round(offsetS * 1000) / 1000;
if (rounded === 0) delete meta.subtitleOffset;
else meta.subtitleOffset = rounded;

fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2), 'utf-8');
console.log(`${videoId} subtitleOffset → ${rounded === 0 ? '(清除)' : `${rounded}s`}`);
