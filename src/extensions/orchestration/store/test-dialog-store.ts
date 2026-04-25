/**
 * Test-dialog Store
 *
 * 职责：管理"画布内测试对话"抽屉的状态 + 画布节点运行态染色。
 *
 * 设计：
 *  - 抽屉开/关、消息列表、运行中的 runId 在这里聚合
 *  - 画布节点状态 (nodeStatus) 也在这里：一份状态，同时服务抽屉和画布
 *  - runner 通过构造函数注入，默认 defaultMockRunner；单测或未来切 Gateway 时替换
 *  - **不引用** useOrchestrationStore —— 两个 store 解耦：send() 的时候传入 canvas
 *    + compile 结果即可。这样 test-dialog 也能被单独测试。
 */
import { create } from 'zustand';
import { compileCanvas } from '../compiler';
import type { CompileContext } from '../compiler';
import type { Canvas } from '../types';
import {
  defaultMockRunner,
  type NodeRunStatus,
  type OrchestrationRunner,
  type RunHandle,
  type RunHandlers,
} from '../runner';

export interface TestDialogMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  ts: number;
  /** 如果这是 assistant 消息，展开后可看各 agent 产出。 */
  perNodeOutput?: Record<string, string>;
}

interface TestDialogState {
  // ─── UI
  open: boolean;
  toggleOpen(): void;
  setOpen(v: boolean): void;

  // ─── 对话
  messages: TestDialogMessage[];
  input: string;
  setInput(v: string): void;

  // ─── 运行态
  runId: string | null;
  running: boolean;
  nodeStatus: Record<string, NodeRunStatus>;
  nodeOutputs: Record<string, string>;
  nodeErrors: Record<string, string>;
  /** 本次运行里用户看得到的全局错误（编译失败 / abort / gateway 断线）。 */
  lastError: string | null;

  // ─── 可注入 runner（便于单测）
  runner: OrchestrationRunner;
  setRunner(r: OrchestrationRunner): void;

  // ─── Actions
  /**
   * 发送用户输入。内部：
   *   1. 立即 append user message
   *   2. compile(canvas, ctx) —— 失败 → system 消息 + lastError
   *   3. 调 runner.start，在事件回调里追加 assistant 消息 / 更新 nodeStatus
   */
  send(canvas: Canvas, ctx: CompileContext, prompt: string): Promise<void>;

  abort(): void;

  /** 清空对话 + 节点染色 + 错误。仅在 !running 时允许调用。 */
  reset(): void;
}

let runHandle: RunHandle | null = null;

function makeId(): string {
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export const useTestDialogStore = create<TestDialogState>((set, get) => ({
  open: false,
  toggleOpen: () => set((s) => ({ open: !s.open })),
  setOpen: (v) => set({ open: v }),

  messages: [],
  input: '',
  setInput: (v) => set({ input: v }),

  runId: null,
  running: false,
  nodeStatus: {},
  nodeOutputs: {},
  nodeErrors: {},
  lastError: null,

  runner: defaultMockRunner,
  setRunner: (r) => set({ runner: r }),

  async send(canvas, ctx, prompt) {
    const text = prompt.trim();
    if (!text) return;
    if (get().running) return; // 串行：上一次没结束不发新的

    // 1) 立即显示用户消息，清输入
    set((s) => ({
      messages: [
        ...s.messages,
        { id: makeId(), role: 'user', content: text, ts: Date.now() },
      ],
      input: '',
      lastError: null,
      nodeStatus: {}, // 新一轮运行重置染色
      nodeOutputs: {},
      nodeErrors: {},
    }));

    // 2) 编译。失败则在对话里显示 system 消息。
    const compiled = compileCanvas(canvas, ctx);
    if (!compiled.ok || !compiled.target) {
      const n = compiled.errors?.length ?? 0;
      const msg = `编译失败：${n} 个问题，请先修复 Validate 报错。`;
      set((s) => ({
        messages: [
          ...s.messages,
          { id: makeId(), role: 'system', content: msg, ts: Date.now() },
        ],
        lastError: msg,
      }));
      return;
    }

    // 3) 起一个新 run；用闭包捕获 per-run 的中间输出
    const perNodeOutput: Record<string, string> = {};

    const handlers: RunHandlers = {
      onNodeStart(nodeId) {
        set((s) => ({
          nodeStatus: { ...s.nodeStatus, [nodeId]: 'running' },
        }));
      },
      onNodeDelta(_nodeId, _delta) {
        // v1 UI 暂不展示增量；gatewayRunner 接入后再开
      },
      onNodeDone(nodeId, finalOutput) {
        if (finalOutput !== undefined) perNodeOutput[nodeId] = finalOutput;
        set((s) => ({
          nodeStatus: { ...s.nodeStatus, [nodeId]: 'done' },
          nodeOutputs:
            finalOutput !== undefined
              ? { ...s.nodeOutputs, [nodeId]: finalOutput }
              : s.nodeOutputs,
        }));
      },
      onNodeError(nodeId, error) {
        set((s) => ({
          nodeStatus: { ...s.nodeStatus, [nodeId]: 'failed' },
          nodeErrors: { ...s.nodeErrors, [nodeId]: error },
        }));
      },
      onFinalMessage(content) {
        set((s) => ({
          messages: [
            ...s.messages,
            {
              id: makeId(),
              role: 'assistant',
              content,
              ts: Date.now(),
              perNodeOutput: { ...perNodeOutput },
            },
          ],
        }));
      },
      onRunDone() {
        set({ running: false, runId: null });
        runHandle = null;
      },
      onRunError(error) {
        set((s) => ({
          running: false,
          runId: null,
          lastError: error,
          messages: [
            ...s.messages,
            {
              id: makeId(),
              role: 'system',
              content: `运行失败：${error}`,
              ts: Date.now(),
            },
          ],
        }));
        runHandle = null;
      },
    };

    set({ running: true });
    try {
      runHandle = await get().runner.start(
        { canvas, target: compiled.target, prompt: text },
        handlers,
      );
      set({ runId: runHandle.runId });
    } catch (err) {
      // runner 约定不会同步 throw；兜底
      set({
        running: false,
        runId: null,
        lastError: (err as Error).message ?? String(err),
      });
      runHandle = null;
    }
  },

  abort() {
    runHandle?.abort();
  },

  reset() {
    if (get().running) return;
    set({
      messages: [],
      nodeStatus: {},
      nodeOutputs: {},
      nodeErrors: {},
      lastError: null,
      input: '',
    });
  },
}));
