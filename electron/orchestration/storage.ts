/**
 * Orchestration 文件级存储（主进程）
 *
 * 目录布局（对应 PRD §8.2）：
 *
 *   ~/.openclaw/orchestrations/
 *     ├── index.json                # OrchestrationMeta[]
 *     └── <orchId>/
 *         ├── canvas.json           # 画布原貌（React Flow 序列化）
 *         ├── compiled/             # 编译产物（留空槽；M3 填）
 *         └── runs/                 # 执行轨迹（M4 填）
 *
 * 画布与编译产物分离 → 未来 OpenClaw 发布原生 team_* 工具只需改编译器，
 * 用户数据零迁移。
 */
import { join } from 'path';
import { promises as fs } from 'fs';
import { logger } from '../utils/logger';
import { getOrchestrationRoot } from './paths';

export interface OrchestrationMetaFile {
  id: string;
  name: string;
  template: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  valid: boolean;
  compiledVersion: number;
}

function orchRoot(): string {
  return getOrchestrationRoot();
}

function orchDir(id: string): string {
  return join(orchRoot(), id);
}

function canvasFile(id: string): string {
  return join(orchDir(id), 'canvas.json');
}

function indexFile(): string {
  return join(orchRoot(), 'index.json');
}

async function ensureDir(p: string): Promise<void> {
  await fs.mkdir(p, { recursive: true });
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    const content = await fs.readFile(path, 'utf-8');
    return JSON.parse(content) as T;
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === 'ENOENT') return null;
    throw err;
  }
}

async function writeJsonAtomic(path: string, data: unknown): Promise<void> {
  const tmp = `${path}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tmp, path);
}

/**
 * 校验 orchId — 只允许 [a-z0-9_-]。防止穿越目录。
 */
function assertSafeId(id: string): void {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) {
    throw new Error(`Unsafe orchestration id: ${id}`);
  }
}

// ──────────────────────────────────────────────────────────────

export async function listOrchestrations(): Promise<OrchestrationMetaFile[]> {
  await ensureDir(orchRoot());
  const idx = await readJson<OrchestrationMetaFile[]>(indexFile());
  return idx ?? [];
}

export async function createOrchestration(
  meta: OrchestrationMetaFile,
  canvas: unknown,
): Promise<void> {
  assertSafeId(meta.id);
  await ensureDir(orchDir(meta.id));
  await ensureDir(join(orchDir(meta.id), 'compiled'));
  await ensureDir(join(orchDir(meta.id), 'runs'));
  await writeJsonAtomic(canvasFile(meta.id), canvas);

  const list = await listOrchestrations();
  if (list.some((o) => o.id === meta.id)) {
    logger.warn(`[orchestration] duplicate id on create: ${meta.id}`);
    return;
  }
  list.unshift(meta);
  await writeJsonAtomic(indexFile(), list);
}

export async function deleteOrchestration(id: string): Promise<void> {
  assertSafeId(id);
  await fs.rm(orchDir(id), { recursive: true, force: true });
  const list = await listOrchestrations();
  const next = list.filter((o) => o.id !== id);
  await writeJsonAtomic(indexFile(), next);
}

export async function loadCanvas<T = unknown>(id: string): Promise<T> {
  assertSafeId(id);
  const canvas = await readJson<T>(canvasFile(id));
  if (!canvas) throw new Error(`Canvas not found: ${id}`);
  return canvas;
}

export async function saveCanvas(id: string, canvas: unknown): Promise<void> {
  assertSafeId(id);
  await ensureDir(orchDir(id));
  await writeJsonAtomic(canvasFile(id), canvas);

  // 更新 index 的 updatedAt / compiledVersion
  const list = await listOrchestrations();
  const idx = list.findIndex((o) => o.id === id);
  if (idx >= 0) {
    list[idx] = {
      ...list[idx],
      updatedAt: new Date().toISOString(),
      valid: true,
      compiledVersion: list[idx].compiledVersion + 1,
    };
    await writeJsonAtomic(indexFile(), list);
  }
}
