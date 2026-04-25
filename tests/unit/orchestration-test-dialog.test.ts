/**
 * Test-dialog runner + store 单测 —— M4 验收护栏
 *
 * 用 immediateMockRunner（零延迟版）跑 4 个模板，断言：
 *   - 节点状态机走到最终态（done / failed）且不遗漏节点
 *   - assistant 消息被 append，messages.length 正确递增
 *   - reset() 清空；running 状态下 reset() 不生效
 *   - 编译失败时发出 system 消息 + lastError
 *
 * 故意不碰 Electron / React Flow：store 是纯 zustand，runner 是纯函数。
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { act } from 'react';
import { getTemplate, TEMPLATES } from '@/extensions/orchestration/templates';
import {
  immediateMockRunner,
  createMockRunner,
} from '@/extensions/orchestration/runner';
import type {
  NodeRunStatus,
  OrchestrationRunner,
  RunHandlers,
} from '@/extensions/orchestration/runner';
import { useTestDialogStore } from '@/extensions/orchestration/store/test-dialog-store';
import type {
  AgentNodeData,
  Canvas,
  TemplateKind,
} from '@/extensions/orchestration/types';

function hydrate(canvas: Canvas): Canvas {
  return {
    ...canvas,
    nodes: canvas.nodes.map((n) => {
      if (n.data.kind !== 'agent') return n;
      const d = n.data as AgentNodeData;
      return {
        ...n,
        data: {
          ...d,
          model: {
            ...d.model,
            model: 'claude-sonnet-test',
            apiKeyRef: {
              scope: `clawx:orch:${canvas.orchId}:${d.agentId}:anthropic-apiKey`,
              fingerprint: '***abc',
            },
          },
        } as AgentNodeData,
      };
    }),
  };
}

function buildCanvas(kind: TemplateKind): Canvas {
  const t = getTemplate(kind);
  if (!t) throw new Error(kind);
  return hydrate(t.factory(`${kind}-mock`));
}

function resetStore(runner: OrchestrationRunner = immediateMockRunner): void {
  useTestDialogStore.setState({
    open: false,
    messages: [],
    input: '',
    runId: null,
    running: false,
    nodeStatus: {},
    nodeOutputs: {},
    nodeErrors: {},
    lastError: null,
    runner,
  });
}

async function flush(): Promise<void> {
  // 让 zustand set 排空 + mock runner Promise 链 resolve
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

// ─── runner 本身（不经过 store） ────────────────────────────────────────

describe('mockRunner · 生命周期完整性', () => {
  for (const { kind } of TEMPLATES) {
    it(`${kind}: 每个 agent 节点最终都走到 done/failed`, async () => {
      const canvas = buildCanvas(kind);
      const target = {
        // compile 结果里本应出现的字段都不碰 runner；只要 kind 对齐即可
        kind:
          kind === 'independent'
            ? 'bindings'
            : kind === 'line'
              ? 'spawn'
              : kind === 'pipeline'
                ? 'workflow'
                : 'workflow-loop',
      } as unknown as Parameters<OrchestrationRunner['start']>[0]['target'];

      // line / workflow-loop 需要特殊 target 结构，这里用真的 compiler
      const { compileCanvas } = await import(
        '@/extensions/orchestration/compiler'
      );
      const compiled = compileCanvas(canvas);
      if (!compiled.ok || !compiled.target) {
        throw new Error(`compile failed for ${kind}: ${JSON.stringify(compiled.errors)}`);
      }

      const statuses: Record<string, NodeRunStatus> = {};
      const finalContent: string[] = [];
      let runDone = false;
      let runError: string | null = null;

      const handlers: RunHandlers = {
        onNodeStart: (id) => {
          statuses[id] = 'running';
        },
        onNodeDone: (id) => {
          statuses[id] = 'done';
        },
        onNodeError: (id, err) => {
          statuses[id] = 'failed';
          void err;
        },
        onFinalMessage: (c) => {
          finalContent.push(c);
        },
        onRunDone: () => {
          runDone = true;
        },
        onRunError: (e) => {
          runError = e;
        },
      };

      await immediateMockRunner.start(
        { canvas, target: compiled.target, prompt: 'hello' },
        handlers,
      );
      await flush();
      // 再等一轮：mock runner 内部有多级 await
      await flush();
      await flush();

      expect(runError).toBeNull();
      expect(runDone).toBe(true);
      expect(finalContent).toHaveLength(1);
      void target;

      // 所有 agent 节点应落在 done
      for (const n of canvas.nodes) {
        if (n.data.kind !== 'agent') continue;
        // independent 并行完成；line 的所有 agent 都 done；pipeline 同理；
        // review-loop 里 producer/reviewer 多次 start/done，最后也是 done
        expect(statuses[n.id]).toBe('done');
      }
    });
  }

  it('abort 后收尾发 onRunError("run aborted")', async () => {
    const canvas = buildCanvas('pipeline');
    const { compileCanvas } = await import('@/extensions/orchestration/compiler');
    const compiled = compileCanvas(canvas);
    if (!compiled.ok || !compiled.target) throw new Error('compile failed');

    let err: string | null = null;
    const runner = createMockRunner({ immediate: false, stepMs: 20 });
    const handle = await runner.start(
      { canvas, target: compiled.target, prompt: 'x' },
      {
        onNodeStart() {},
        onNodeDone() {},
        onNodeError() {},
        onFinalMessage() {},
        onRunDone() {},
        onRunError(e) {
          err = e;
        },
      },
    );
    handle.abort();
    // 等 runner 内部定时器跑一轮后收尾
    await new Promise((r) => setTimeout(r, 80));
    expect(err).toBe('run aborted');
  });
});

// ─── store 集成 ─────────────────────────────────────────────────────────

describe('test-dialog-store · 通过 runner 驱动状态机', () => {
  beforeEach(() => resetStore(immediateMockRunner));

  it('pipeline: send → 每个 agent 节点 done，messages 新增 user+assistant', async () => {
    const canvas = buildCanvas('pipeline');
    const store = useTestDialogStore;
    await act(async () => {
      await store.getState().send(canvas, {}, '研发 → QA → 运维');
      await flush();
      await flush();
      await flush();
    });

    const s = store.getState();
    expect(s.running).toBe(false);
    expect(s.lastError).toBeNull();
    // 两条消息：user + assistant
    expect(s.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    // 三个 agent 节点全部 done
    for (const id of ['dev', 'qa', 'ops']) {
      expect(s.nodeStatus[id]).toBe('done');
    }
    // perNodeOutput 包含 3 个条目
    const assistant = s.messages[1];
    expect(Object.keys(assistant.perNodeOutput ?? {}).sort()).toEqual([
      'dev',
      'ops',
      'qa',
    ]);
  });

  it('编译失败 → system 消息 + lastError 非空，不改 running', async () => {
    // 把一个 agent 的 model 清空，compile 会报 MODEL_MISSING
    const base = buildCanvas('independent');
    const broken: Canvas = {
      ...base,
      nodes: base.nodes.map((n) =>
        n.data.kind === 'agent' && n.data.agentId === 'sales'
          ? {
              ...n,
              data: { ...n.data, model: { ...n.data.model, model: '' } },
            }
          : n,
      ),
    };
    const store = useTestDialogStore;
    await act(async () => {
      await store.getState().send(broken, {}, 'hi');
      await flush();
    });
    const s = store.getState();
    expect(s.running).toBe(false);
    expect(s.lastError).toMatch(/编译失败/);
    expect(s.messages.map((m) => m.role)).toEqual(['user', 'system']);
  });

  it('running 期间重复 send 被忽略（串行）', async () => {
    const canvas = buildCanvas('pipeline');
    // 用一个"卡住"的 runner 模拟长时间运行
    const blockingRunner: OrchestrationRunner = {
      async start() {
        // 永不触发 handlers，只返回 handle
        return {
          runId: 'blocking',
          abort() {},
        };
      },
    };
    resetStore(blockingRunner);
    const store = useTestDialogStore;
    await act(async () => {
      await store.getState().send(canvas, {}, 'first');
      await flush();
    });
    expect(store.getState().running).toBe(true);
    // 第二次 send 应该直接被忽略
    const before = store.getState().messages.length;
    await act(async () => {
      await store.getState().send(canvas, {}, 'second');
      await flush();
    });
    expect(store.getState().messages.length).toBe(before);
  });

  it('reset: 非 running 时清空；running 时不生效', async () => {
    const canvas = buildCanvas('pipeline');
    const store = useTestDialogStore;
    await act(async () => {
      await store.getState().send(canvas, {}, 'q');
      await flush();
      await flush();
      await flush();
    });
    expect(store.getState().messages.length).toBeGreaterThan(0);
    store.getState().reset();
    expect(store.getState().messages).toEqual([]);
    expect(store.getState().nodeStatus).toEqual({});

    // running 状态下 reset 无效
    const blockingRunner: OrchestrationRunner = {
      async start() {
        return { runId: 'b', abort() {} };
      },
    };
    resetStore(blockingRunner);
    await act(async () => {
      await store.getState().send(canvas, {}, 'q');
      await flush();
    });
    useTestDialogStore.setState((s) => ({
      messages: [
        ...s.messages,
        { id: 'x', role: 'user', content: 'keep', ts: 0 },
      ],
    }));
    const before = store.getState().messages.length;
    store.getState().reset();
    expect(store.getState().messages.length).toBe(before); // unchanged
  });
});
