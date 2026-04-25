/**
 * Orchestration 密钥服务（主进程）
 *
 * PRD §8.5: "API Key / APP Secret 从不进入 Zustand store"
 *
 * 本 v1 实现存在一个**已知缺口**：ClawX 现有 secret-store 基于 electron-store
 * 文件（加密落盘），而 PRD 要求 OS Keychain（keytar）。这两套语义在"密钥
 * 不返回 renderer"这一点上等价（都是 main 保管、renderer 只拿指纹）；
 * 真正差异在"攻击者拿到 ~/Library/Application Support/clawx 文件后能否
 * 解密"。要升级到真正的 keychain，只需在 KeychainBackend 里把 getImpl()
 * 替换为 keytar 即可，其他层无需改动。
 *
 * 这里我们先做**抽象接口 + 文件后端**，等 keytar 引入再无感替换。
 *
 * 指纹生成策略：取 sha256(value)[0..3] → base62，形如 "***Ab9"。
 * 只用于 UI 显示"已设置某 key"，不反推原值。
 */
import { createHash } from 'crypto';
import { join } from 'path';
import { promises as fs } from 'fs';
import { getOrchestrationRoot } from './paths';

const SECRET_FILE = () => join(getOrchestrationRoot(), '.secrets.json');

interface StoredSecret {
  fingerprint: string;
  /** v1 先落文件；M5 改为 keytar 时可丢弃此字段 */
  value: string;
}

type SecretMap = Record<string, StoredSecret>;

async function readSecrets(): Promise<SecretMap> {
  try {
    const content = await fs.readFile(SECRET_FILE(), 'utf-8');
    return JSON.parse(content) as SecretMap;
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === 'ENOENT') return {};
    throw err;
  }
}

async function writeSecrets(map: SecretMap): Promise<void> {
  const file = SECRET_FILE();
  await fs.mkdir(getOrchestrationRoot(), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(map, null, 2), 'utf-8');
  await fs.rename(tmp, file);
  // 尽力限制权限：0o600 owner-only
  try { await fs.chmod(file, 0o600); } catch { /* windows 无 chmod，忽略 */ }
}

/**
 * 接受明文，返回指纹。明文仅在本函数生命周期内存在，不返回 renderer。
 */
function fingerprintOf(value: string): string {
  const digest = createHash('sha256').update(value).digest();
  // 前 3 个字节 → base62-ish 6 字符
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let out = '***';
  let n = (digest[0] << 16) | (digest[1] << 8) | digest[2];
  for (let i = 0; i < 3; i++) {
    out += chars[n % chars.length];
    n = Math.floor(n / chars.length);
  }
  return out;
}

function assertScopeShape(scope: string): void {
  // 形如 clawx:orch:<orchId>:<agentId>:<purpose>
  //  · orchId / agentId 段沿用 OpenClaw 硬要求：小写、[a-z0-9_-]、字母/数字开头、≤64 字符
  //  · purpose 段是纯内部路径，允许大小写和更多字符（如 "custom-apiKey"、"slack-AbC-botToken"），
  //    长度放到 80，避免 channel binding 拼出来超长
  //
  // 严格校验前三段 (clawx:orch:<orchId>:<agentId>) 避免 renderer
  // 越权读其它命名空间（如 clawx:provider:*）。
  if (
    !/^clawx:orch:[a-z0-9][a-z0-9_-]{0,63}:[a-z0-9][a-z0-9_-]{0,63}:[A-Za-z0-9_-]{1,80}$/.test(scope)
  ) {
    throw new Error(`Invalid or disallowed scope: ${scope}`);
  }
}

export interface SecretSetResult {
  ok: true;
  fingerprint: string;
  scope: string;
}

export async function secretSet(scope: string, value: string): Promise<SecretSetResult> {
  assertScopeShape(scope);
  if (!value) throw new Error('Secret value cannot be empty');
  const fingerprint = fingerprintOf(value);
  const map = await readSecrets();
  map[scope] = { fingerprint, value };
  await writeSecrets(map);
  return { ok: true, fingerprint, scope };
}

/**
 * 仅返回指纹，不返回明文。明文只由同进程的 compiler / RPC 组装器读取。
 */
export async function secretFingerprint(scope: string): Promise<string | null> {
  assertScopeShape(scope);
  const map = await readSecrets();
  return map[scope]?.fingerprint ?? null;
}

export async function secretDelete(scope: string): Promise<void> {
  assertScopeShape(scope);
  const map = await readSecrets();
  if (scope in map) {
    delete map[scope];
    await writeSecrets(map);
  }
}

/**
 * 内部 API — 只供同进程使用（compiler / gateway rpc 组装器）。
 * **不要**把本函数经 IPC 暴露给 renderer。
 */
export async function _internalGetSecret(scope: string): Promise<string | null> {
  assertScopeShape(scope);
  const map = await readSecrets();
  return map[scope]?.value ?? null;
}
