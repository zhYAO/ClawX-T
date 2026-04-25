/**
 * Orchestration 编译产物持久化（主进程）
 *
 * 对应 PRD §8.2 的目录布局：
 *   <orchId>/compiled/
 *     ├── target.json         # CompileTarget（结构化，便于 diff / 审计）
 *     ├── agents.patch.json   # agent 列表（可直接 merge 进 openclaw.json）
 *     ├── bindings.patch.json # independent 模板才写；其它模板写空数组
 *     ├── spawn.patch.json    # line 模板才写
 *     └── workflow.yaml       # pipeline / review-loop 才写
 *
 * 关键约束：
 *   - 写入是"先写 tmp 再 rename"的原子操作，避免半写状态。
 *   - 上游传进来的 CompileTarget 由 renderer 的编译器生成，主进程只做落盘；
 *     如果未来需要主进程独立重编译（防御式），把 compiler 挪到共享层即可。
 *   - 每次 save 会**清空再重写**整个 compiled/ 目录，避免老模板残留文件。
 */
import { join } from 'path';
import { promises as fs } from 'fs';
import { logger } from '../utils/logger';
import { getOrchestrationRoot } from './paths';

/**
 * 与 src/extensions/orchestration/types.ts 的 CompileTarget 对齐。
 * 主进程不做强类型（省得跨两条 tsconfig），只对必须字段做运行时检查。
 */
export type CompileTargetIn =
  | {
      kind: 'bindings';
      agents: unknown[];
      bindings: unknown[];
    }
  | {
      kind: 'spawn';
      orchestrator: unknown;
      workers: unknown[];
      aggregator: unknown;
      systemPromptPatch: string;
    }
  | {
      kind: 'workflow' | 'workflow-loop';
      yaml: string;
      minLobsterVersion: string;
      agents: unknown[];
      steps?: unknown[];
      loop?: unknown;
    };

function compiledDir(orchId: string): string {
  return join(getOrchestrationRoot(), orchId, 'compiled');
}

async function writeJsonAtomic(path: string, data: unknown): Promise<void> {
  const tmp = `${path}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tmp, path);
}

async function writeTextAtomic(path: string, text: string): Promise<void> {
  const tmp = `${path}.tmp`;
  await fs.writeFile(tmp, text, 'utf-8');
  await fs.rename(tmp, path);
}

/** 清理 compiled/ 下除 target.json 外的可能残留，避免模板切换后老文件留着误导。 */
async function clearStaleArtifacts(dir: string): Promise<void> {
  const names = ['agents.patch.json', 'bindings.patch.json', 'spawn.patch.json', 'workflow.yaml'];
  await Promise.all(
    names.map(async (n) => {
      try {
        await fs.unlink(join(dir, n));
      } catch {
        /* not found — ignore */
      }
    }),
  );
}

export async function writeCompiled(
  orchId: string,
  target: CompileTargetIn,
): Promise<string[]> {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(orchId)) {
    throw new Error(`Unsafe orchestration id: ${orchId}`);
  }
  if (!target || typeof target !== 'object') {
    throw new Error('writeCompiled: target payload must be a structured object');
  }

  const dir = compiledDir(orchId);
  await fs.mkdir(dir, { recursive: true });
  await clearStaleArtifacts(dir);

  const paths: string[] = [];

  // 1) 写结构化产物（所有模板共有）
  const targetPath = join(dir, 'target.json');
  await writeJsonAtomic(targetPath, target);
  paths.push(targetPath);

  // 2) 写 agents.patch.json（所有模板都有 agent 列表）
  const agents =
    target.kind === 'bindings'
      ? target.agents
      : target.kind === 'spawn'
        ? [target.orchestrator, ...target.workers]
        : target.agents;
  const agentsPath = join(dir, 'agents.patch.json');
  await writeJsonAtomic(agentsPath, { agents });
  paths.push(agentsPath);

  // 3) 模板专属产物
  if (target.kind === 'bindings') {
    const bindingsPath = join(dir, 'bindings.patch.json');
    await writeJsonAtomic(bindingsPath, { bindings: target.bindings });
    paths.push(bindingsPath);
  } else if (target.kind === 'spawn') {
    const spawnPath = join(dir, 'spawn.patch.json');
    await writeJsonAtomic(spawnPath, {
      orchestrator: target.orchestrator,
      workers: target.workers,
      aggregator: target.aggregator,
      systemPromptPatch: target.systemPromptPatch,
    });
    paths.push(spawnPath);
  } else {
    // workflow / workflow-loop
    const yamlPath = join(dir, 'workflow.yaml');
    await writeTextAtomic(yamlPath, target.yaml);
    paths.push(yamlPath);
  }

  logger.info(`[orchestration] compiled artifacts written: ${orchId} (${target.kind})`);
  return paths;
}

/** 读回 target.json（供调试 / 回放用）。 */
export async function readCompiledTarget(orchId: string): Promise<CompileTargetIn | null> {
  try {
    const content = await fs.readFile(join(compiledDir(orchId), 'target.json'), 'utf-8');
    return JSON.parse(content) as CompileTargetIn;
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    if (e.code === 'ENOENT') return null;
    throw err;
  }
}
