/**
 * Mock Runner —— 不依赖 Gateway，拓扑顺序模拟 agent 生命周期
 *
 * 用处：
 *   1) 开发期：让测试对话抽屉 + 画布染色的 UI 可落地，不用先打通 Gateway
 *   2) e2e / 单测：时间可控、结果确定
 *
 * 行为：
 *   - independent：所有 agent 并行，同时变蓝 → 错峰变绿
 *   - line：orchestrator 先跑，之后 workers 按顺序（模拟 sessions_spawn 一次发一个）
 *   - pipeline：严格按拓扑顺序串行
 *   - review-loop：producer / reviewer 交替，循环到 maxIterations（或被 break 的常数近似）
 *
 * 以上"并行/串行"在 mock 里都是 setTimeout 编排，实际 Gateway 实现会换真事件流。
 */
import type {
  AgentNodeData,
  Canvas,
  CompileTarget,
  LoopNodeData,
} from '../types';
import { topologicalOrder } from '../compiler/common';
import type {
  OrchestrationRunner,
  RunHandle,
  RunHandlers,
  RunInput,
} from './types';

/** 单次运行期间 runner 可配置的时序。单测里会传 0 让事件同步触发。 */
export interface MockRunnerOptions {
  /** 每个节点的 running 持续时间 (ms)。默认 600。 */
  stepMs?: number;
  /** 模拟评审闭环时"通过"的轮次（从 1 开始）。默认 2，即第 2 轮 producer 通过。 */
  reviewApproveAt?: number;
  /**
   * 若为 true，则不走真实 setTimeout，而是 Promise.resolve 串联，便于单测。
   */
  immediate?: boolean;
}

export function createMockRunner(opts: MockRunnerOptions = {}): OrchestrationRunner {
  const stepMs = opts.stepMs ?? 600;
  const reviewApproveAt = Math.max(1, opts.reviewApproveAt ?? 2);
  const immediate = Boolean(opts.immediate);

  async function start(input: RunInput, handlers: RunHandlers): Promise<RunHandle> {
    const runId = `mock-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    let aborted = false;

    const sleep = (ms: number) =>
      immediate ? Promise.resolve() : new Promise<void>((r) => setTimeout(r, ms));

    const handle: RunHandle = {
      runId,
      abort() {
        aborted = true;
      },
    };

    const pending = (async () => {
      try {
        switch (input.canvas.template) {
          case 'independent':
            await runIndependent(input, handlers, sleep, stepMs, () => aborted);
            break;
          case 'line':
            await runLine(input, handlers, sleep, stepMs, () => aborted);
            break;
          case 'pipeline':
            await runPipeline(input, handlers, sleep, stepMs, () => aborted);
            break;
          case 'review-loop':
            await runReviewLoop(
              input,
              handlers,
              sleep,
              stepMs,
              reviewApproveAt,
              () => aborted,
            );
            break;
          default: {
            const _exhaustive: never = input.canvas.template;
            throw new Error(`Unknown template ${String(_exhaustive)}`);
          }
        }
        if (!aborted) handlers.onRunDone();
        else handlers.onRunError('run aborted');
      } catch (err) {
        handlers.onRunError((err as Error).message ?? String(err));
      }
    })();

    // 吞掉 pending 未处理的 rejection —— handlers 已经收到了 onRunError
    pending.catch(() => {});

    return handle;
  }

  return { start };
}

// ─── 模板执行器 ───────────────────────────────────────────────────────────

function agentNodes(canvas: Canvas): Array<{ id: string; data: AgentNodeData }> {
  return canvas.nodes
    .filter((n) => n.data.kind === 'agent')
    .map((n) => ({ id: n.id, data: n.data as AgentNodeData }));
}

function shortName(a: { data: AgentNodeData }): string {
  return a.data.displayName || a.data.agentId;
}

async function runIndependent(
  input: RunInput,
  h: RunHandlers,
  sleep: (ms: number) => Promise<void>,
  stepMs: number,
  isAborted: () => boolean,
): Promise<void> {
  // 所有 agent 并行启动
  const agents = agentNodes(input.canvas);
  for (const a of agents) h.onNodeStart(a.id);
  // 错峰结束，产生一点"动画感"
  const finishOrder = [...agents];
  for (let i = 0; i < finishOrder.length; i++) {
    if (isAborted()) return;
    await sleep(stepMs / 2);
    const a = finishOrder[i];
    h.onNodeDone(a.id, `(mock) ${shortName(a)} 就绪`);
  }
  h.onFinalMessage(
    `(mock · 独立职能) 已就绪：${agents.map((a) => shortName(a)).join(' / ')}。` +
      `\n独立职能模板不会立即产出答复，等真实 Channel 消息进来后每个 agent 各自处理。\n` +
      `本次输入："${input.prompt}"`,
  );
}

async function runLine(
  input: RunInput,
  h: RunHandlers,
  sleep: (ms: number) => Promise<void>,
  stepMs: number,
  isAborted: () => boolean,
): Promise<void> {
  if (input.target.kind !== 'spawn') {
    throw new Error(`line runner expects spawn target, got ${input.target.kind}`);
  }
  const orchestratorId = input.target.orchestrator.id;
  // 找回 orchestrator 对应的画布 nodeId（v1 agentId === nodeId）
  const workers = input.target.workers.map((w) => w.id);

  h.onNodeStart(orchestratorId);
  await sleep(stepMs);
  if (isAborted()) return;

  // orchestrator 决定派发（mock 里我们"派发所有 worker"）
  for (const wid of workers) {
    if (isAborted()) return;
    h.onNodeStart(wid);
    await sleep(stepMs);
    h.onNodeDone(wid, `(mock) ${wid} 完成子任务`);
  }
  if (isAborted()) return;

  // 聚合完成后 orchestrator 汇总
  h.onNodeDone(orchestratorId, '(mock) 汇总各 worker 输出');
  h.onFinalMessage(
    `(mock · 直线管理) orchestrator=${orchestratorId} 派发了 ` +
      `${workers.length} 个 worker：${workers.join(', ')}。\n` +
      `本次输入："${input.prompt}"`,
  );
}

async function runPipeline(
  input: RunInput,
  h: RunHandlers,
  sleep: (ms: number) => Promise<void>,
  stepMs: number,
  isAborted: () => boolean,
): Promise<void> {
  if (input.target.kind !== 'workflow') {
    throw new Error(`pipeline runner expects workflow target, got ${input.target.kind}`);
  }
  // 走 compiler 的 topological ordering，保证一致性
  const order = topologicalOrder(input.canvas).filter((id) =>
    input.canvas.nodes.some((n) => n.id === id && n.data.kind === 'agent'),
  );
  let carry = input.prompt;
  for (const id of order) {
    if (isAborted()) return;
    h.onNodeStart(id);
    await sleep(stepMs);
    carry = `(mock) ${id} 处理 "${carry.slice(0, 40)}${carry.length > 40 ? '…' : ''}"`;
    h.onNodeDone(id, carry);
  }
  h.onFinalMessage(`(mock · 流水线) 最终输出：${carry}`);
}

async function runReviewLoop(
  input: RunInput,
  h: RunHandlers,
  sleep: (ms: number) => Promise<void>,
  stepMs: number,
  approveAt: number,
  isAborted: () => boolean,
): Promise<void> {
  if (input.target.kind !== 'workflow-loop') {
    throw new Error(
      `review-loop runner expects workflow-loop target, got ${input.target.kind}`,
    );
  }
  const agents = agentNodes(input.canvas);
  const producer = agents.find((a) => a.data.role === 'worker');
  const reviewer = agents.find((a) => a.data.role === 'reviewer');
  if (!producer || !reviewer) {
    throw new Error('review-loop mock: missing producer/reviewer in canvas');
  }
  const loopNode = input.canvas.nodes.find((n) => n.type === 'loop');
  const loopData = (loopNode?.data?.kind === 'loop' ? loopNode.data : null) as
    | LoopNodeData
    | null;
  const maxIter = Math.max(1, loopData?.maxIterations ?? 3);
  const approved = Math.min(maxIter, approveAt);

  let draft = `(mock) 初稿 for "${input.prompt}"`;
  for (let i = 1; i <= approved; i++) {
    if (isAborted()) return;
    h.onNodeStart(producer.id);
    await sleep(stepMs);
    draft = `(mock) iter#${i} ${shortName(producer)} 产出稿件`;
    h.onNodeDone(producer.id, draft);

    if (isAborted()) return;
    h.onNodeStart(reviewer.id);
    await sleep(stepMs);
    if (i < approved) {
      h.onNodeDone(reviewer.id, `(mock) iter#${i} 驳回并反馈`);
    } else {
      h.onNodeDone(reviewer.id, `(mock) iter#${i} 通过 ✅`);
    }
  }
  h.onFinalMessage(
    `(mock · 评审闭环) 第 ${approved}/${maxIter} 轮通过。最终稿：${draft}`,
  );
}

// ─── 工厂（避免在调用点写 new / options 分散） ─────────────────────────────

/** 默认实例：stepMs=600ms，工程调试用。 */
export const defaultMockRunner: OrchestrationRunner = createMockRunner();

/** 单测用：立即 resolve，不吃时钟。 */
export const immediateMockRunner: OrchestrationRunner = createMockRunner({
  immediate: true,
});

// 导出给 store 方便替换
export type { CompileTarget };
