/**
 * 👔 直线管理 → `spawn` 目标
 *
 * 编译策略：
 *   - orchestrator 节点配置保留（供 Gateway 实例化）
 *   - workers 保留，其 id 注入到 orchestrator 的 system prompt，告诉 LLM
 *     "遇到 X 场景必须 sessions_spawn 下列子 agent 之一"
 *   - aggregator 的 strategy 作为独立字段带出，M4 会用它来决定如何把多个
 *     worker 结果合并回主对话
 *
 * PRD §8.3 原话："orchestrator 配置 + system prompt 注入"——这里的注入
 * 采用结构化 + 可读两段式，方便后续用户自定义覆盖。
 */
import type {
  AggregatorNodeData,
  Canvas,
  CanvasNode,
  SpawnTarget,
} from '../types';
import { agentsByRole, agentsOf, toCompiledAgent } from './common';

function buildSystemPromptPatch(workers: { id: string; displayName: string; role: string }[]): string {
  if (workers.length === 0) return '';
  const lines: string[] = [
    '',
    '──── Team Orchestration (auto-generated, do not edit) ────',
    '你是一个 Orchestrator。你可以通过工具 `sessions_spawn` 派发任务给以下子 agent：',
    '',
  ];
  for (const w of workers) {
    lines.push(`  - id: ${w.id}  ·  role: ${w.role}  ·  name: ${w.displayName}`);
  }
  lines.push('');
  lines.push('使用规则：');
  lines.push('  1. 只在需要专业能力或并行推进时才 spawn；能直接回答的不要 spawn。');
  lines.push('  2. 一次 spawn 只发给一个子 agent，多并行请分多次 spawn。');
  lines.push('  3. 子 agent 返回后，你负责把结果汇总回用户；需要多方结果时再做 aggregate。');
  lines.push('──────────────────────────────────────────────────────────');
  return lines.join('\n');
}

export function compileLine(canvas: Canvas): SpawnTarget {
  const orchestrators = agentsByRole(canvas, 'orchestrator');
  if (orchestrators.length !== 1) {
    throw new Error(
      `line template expects exactly 1 orchestrator, got ${orchestrators.length}`,
    );
  }
  const orchestrator = orchestrators[0];
  const workers = agentsOf(canvas).filter((a) => a.role === 'worker');
  if (workers.length === 0) {
    throw new Error('line template requires ≥ 1 worker');
  }

  const aggNode: CanvasNode | undefined = canvas.nodes.find(
    (n) => n.type === 'aggregator',
  );
  const strategy: AggregatorNodeData['strategy'] =
    aggNode && aggNode.data.kind === 'aggregator' ? aggNode.data.strategy : 'summarize';

  const systemPromptPatch = buildSystemPromptPatch(
    workers.map((w) => ({ id: w.agentId, displayName: w.displayName, role: w.role })),
  );

  return {
    kind: 'spawn',
    orchestrator: toCompiledAgent(canvas.orchId, orchestrator, { systemPromptPatch }),
    workers: workers.map((w) => toCompiledAgent(canvas.orchId, w)),
    aggregator: { strategy },
    systemPromptPatch,
  };
}
