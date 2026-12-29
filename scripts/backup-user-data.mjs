// 从 Render 拉取用户数据备份到本地（用于 Render 故障后恢复 / 换部署）。
//
// 用法：
//   node scripts/backup-user-data.mjs
//
// 环境变量（可选）：
//   BACKUP_BASE_URL  服务地址，默认 https://vibe-english.onrender.com
//   ADMIN_TOKEN      已有新版 admin 会话 Cookie 的值（提供则跳过登录）
//   ADMIN_USER       管理员用户名，默认 admin
//   ADMIN_PASS       管理员密码（缺省时交互式提示输入）
//   BACKUP_DIR       备份输出目录，默认 backups/

import fs from 'fs';
import path from 'path';
import readline from 'readline/promises';

const BASE = (process.env.BACKUP_BASE_URL || 'https://vibe-english.onrender.com').replace(/\/+$/, '');
const ADMIN_USER = process.env.ADMIN_USER || 'admin';

function prompt(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return rl.question(q).finally(() => rl.close());
}

async function main() {
  const origin = new URL(BASE).origin;
  let cookie = process.env.ADMIN_TOKEN ? `ve-session=${process.env.ADMIN_TOKEN}` : '';
  let ownsSession = false;
  if (!cookie) {
    let pass = process.env.ADMIN_PASS;
    if (!pass) pass = await prompt(`管理员 ${ADMIN_USER} 的密码: `);
    const login = await fetch(`${BASE}/api/auth/login`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ username: ADMIN_USER, password: pass }),
    });
    const data = await login.json();
    cookie = (login.headers.getSetCookie?.() ?? [login.headers.get('set-cookie') ?? ''])
      .find(value => value.startsWith('ve-session='))?.split(';', 1)[0] ?? '';
    if (!login.ok || !cookie) throw new Error(data?.error || `HTTP ${login.status}`);
    ownsSession = true;
  }

  let res;
  try {
    res = await fetch(`${BASE}/api/admin/backup`, {
      redirect: 'error',
      headers: { Cookie: cookie },
    });
  } finally {
    if (ownsSession) {
      await fetch(`${BASE}/api/auth/logout`, {
        method: 'POST',
        redirect: 'error',
        headers: { Cookie: cookie, Origin: origin },
      }).catch(() => {});
    }
  }
  if (!res.ok) {
    if (res.status === 401 && !ownsSession) {
      throw new Error('ADMIN_TOKEN 已过期或是旧版令牌。请改用 ADMIN_USER 和 ADMIN_PASS 登录。');
    }
    console.error('[backup] 拉取失败: HTTP', res.status);
    process.exit(1);
  }

  const { generatedAt, files } = await res.json();
  const outDir = path.join(process.cwd(), process.env.BACKUP_DIR || 'backups', generatedAt.replace(/[:.]/g, '-'));
  fs.mkdirSync(outDir, { recursive: true });

  let count = 0;
  for (const [name, content] of Object.entries(files)) {
    if (!content) continue;
    fs.writeFileSync(path.join(outDir, name), content, 'utf-8');
    count++;
  }

  console.log(`[backup] 已保存 ${count} 个文件 → ${outDir}`);
}

main().catch((e) => {
  console.error('[backup] 出错:', e.message);
  process.exit(1);
});
