/**
 * Orchestration Store
 *
 * 职责：管理编排列表、当前画布、节点选中态、校验结果。
 *
 * 重要不变式：
 *  - 这里**不存**任何 API Key 明文，只存 SecretRef。
 *  - 持久化走 IPC（orchestration:*），文件落盘在主进程 (~/.openclaw/orchestrations/)。
 *  - 画布数据 (canvas.json) 与编译产物 (compiled/*) 分离，本 store 只管画布。
 */
import { create } from 'zustand';
import type {
  AgentNodeData,
  Canvas,
  CanvasEdge,
  CanvasNode,
  CompileResult,
  OrchestrationMeta,
  TemplateKind,
  ValidationError,
} from '../types';
import { validateCanvas } from '../validation';
import { compileCanvas, type CompileContext } from '../compiler';
import { getTemplate } from '../templates';
import { orchestrationIpc } from '../ipc/client';

interface OrchestrationState {
  // ─── 列表页数据
  list: OrchestrationMeta[];
  listLoading: boolean;
  listError: string | null;

  // ─── 当前编辑器状态
  currentOrchId: string | null;
  canvas: Canvas | null;
  selectedNodeId: string | null;
  /** 脏标志：当前画布是否有未保存的改动 */
  dirty: boolean;
  validationErrors: ValidationError[];
  /**
   * 编译上下文（Lobster 版本等环境信息）。M3 暴露字段但默认 undefined，
   * 意味着 workflow 模板不做版本校验；M5 的 Settings Tab 会用 `setCompileContext`
   * 注入用户配置的版本号，届时 Dry Run / Save 会自动开启校验。
   */
  compileContext: CompileContext;
  setCompileContext(ctx: CompileContext): void;

  // ─── 列表操作
  fetchList(): Promise<void>;
  createFromTemplate(template: TemplateKind, name: string): Promise<string>;
  deleteOrch(id: string): Promise<void>;

  // ─── 编辑器操作
  openOrch(id: string): Promise<void>;
  closeOrch(): void;
  selectNode(nodeId: string | null): void;
  updateNodeData(nodeId: string, updater: (data: Canvas['nodes'][number]['data']) => Canvas['nodes'][number]['data']): void;

  /**
   * 直线管理模板专属：新增一个 Worker 节点。
   * 返回新节点 id；若当前画布不是 line 模板则返回 null。
   */
  addLineWorker(): string | null;
  /**
   * 直线管理模板专属：删除一个 Worker 节点。
   * 只有 template === 'line' 且该节点 role === 'worker' 且删除后仍 ≥ 1 个
   * worker 时才会执行；否则返回 false。
   */
  removeLineWorker(nodeId: string): boolean;

  validate(): ValidationError[];
  /**
   * Dry Run：validate + compile 一把过。不落盘。
   * 返回 CompileResult（前端 UI 据此显示 Dry Run 通过/不通过 + 错误列表）。
   */
  dryRun(): CompileResult;
  save(): Promise<void>;
}

// ──────────────────────────────────────────────────────────────
// 直线管理模板：worker 增删辅助
// ──────────────────────────────────────────────────────────────

/** 找出下一个空闲的 worker_N 序号，保证 agentId 唯一。 */
function nextWorkerIndex(canvas: Canvas): number {
  const used = new Set<number>();
  for (const n of canvas.nodes) {
    if (n.data.kind !== 'agent') continue;
    const m = /^worker_(\d+)$/.exec(n.data.agentId);
    if (m) used.add(parseInt(m[1], 10));
    const mNodeId = /^worker_(\d+)$/.exec(n.id);
    if (mNodeId) used.add(parseInt(mNodeId[1], 10));
  }
  let i = 1;
  while (used.has(i)) i += 1;
  return i;
}

/** 根据现有 worker 计算新 worker 的垂直位置（横坐标与 aggregator 前保持一致）。 */
function nextWorkerPosition(canvas: Canvas): { x: number; y: number } {
  const workers = canvas.nodes.filter(
    (n) => n.data.kind === 'agent' && (n.data as AgentNodeData).role === 'worker',
  );
  if (workers.length === 0) {
    // fallback：按 line 模板默认坐标
    return { x: 500, y: 220 };
  }
  const maxY = Math.max(...workers.map((w) => w.position.y));
  const x = workers[0].position.x;
  return { x, y: maxY + 140 };
}

/** 创建一个 worker 节点与它的两条边（coordinator→worker, worker→aggregator）。 */
function buildLineWorker(
  canvas: Canvas,
  coordinatorId: string,
  aggregatorId: string,
): { node: CanvasNode; edges: CanvasEdge[] } {
  const idx = nextWorkerIndex(canvas);
  const id = `worker_${idx}`;
  const data: AgentNodeData = {
    kind: 'agent',
    agentId: id,
    displayName: `Worker ${idx}`,
    role: 'worker',
    model: { provider: 'anthropic', model: '' },
    tools: { allow: [], deny: [], execEnabled: false, execApproval: 'per-action' },
    channelBindings: [],
    runtime: { timeoutSec: 60, retry: 2, backoff: 2 },
  };
  const position = nextWorkerPosition(canvas);
  const node: CanvasNode = { id, type: 'agent', position, data };
  // 生成不冲突的边 id
  let edgeNum = canvas.edges.length + 1;
  while (canvas.edges.some((e) => e.id === `e${edgeNum}`)) edgeNum += 1;
  const edgeIdA = `e${edgeNum}`;
  const edgeIdB = `e${edgeNum + 1}`;
  const edges: CanvasEdge[] = [
    { id: edgeIdA, source: coordinatorId, target: id, kind: 'reference', label: 'spawn' },
    { id: edgeIdB, source: id, target: aggregatorId, kind: 'message' },
  ];
  return { node, edges };
}

/** 生成一个 URL-safe 的 orch id */
function genOrchId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'orch';
  return `${slug}-${Math.random().toString(36).slice(2, 8)}`;
}

export const useOrchestrationStore = create<OrchestrationState>((set, get) => ({
  list: [],
  listLoading: false,
  listError: null,

  currentOrchId: null,
  canvas: null,
  selectedNodeId: null,
  dirty: false,
  validationErrors: [],
  compileContext: {},
  setCompileContext(ctx) {
    set({ compileContext: ctx });
  },

  // ─────────────────────────────────────────────────────────
  async fetchList() {
    set({ listLoading: true, listError: null });
    try {
      const list = await orchestrationIpc.list();
      set({ list, listLoading: false });
    } catch (err) {
      set({ listError: String(err), listLoading: false });
    }
  },

  async createFromTemplate(template, name) {
    const meta = getTemplate(template);
    if (!meta) throw new Error(`Unknown template: ${template}`);
    const id = genOrchId(name);
    const canvas = meta.factory(id);
    const now = new Date().toISOString();
    const orchMeta: OrchestrationMeta = {
      id,
      name,
      template,
      createdAt: now,
      updatedAt: now,
      valid: false,
      compiledVersion: 0,
    };
    await orchestrationIpc.create({ meta: orchMeta, canvas });
    // 乐观更新：先插入本地列表，随后 fetchList 会校正
    set((s) => ({ list: [orchMeta, ...s.list] }));
    return id;
  },

  async deleteOrch(id) {
    await orchestrationIpc.delete(id);
    set((s) => ({
      list: s.list.filter((o) => o.id !== id),
      ...(s.currentOrchId === id ? { currentOrchId: null, canvas: null, dirty: false } : {}),
    }));
  },

  // ─────────────────────────────────────────────────────────
  async openOrch(id) {
    const canvas = await orchestrationIpc.loadCanvas(id);
    set({
      currentOrchId: id,
      canvas,
      selectedNodeId: null,
      dirty: false,
      validationErrors: [],
    });
  },

  closeOrch() {
    set({
      currentOrchId: null,
      canvas: null,
      selectedNodeId: null,
      dirty: false,
      validationErrors: [],
    });
  },

  selectNode(nodeId) {
    set({ selectedNodeId: nodeId });
  },

  updateNodeData(nodeId, updater) {
    const canvas = get().canvas;
    if (!canvas) return;
    const nextNodes = canvas.nodes.map((n) =>
      n.id === nodeId ? { ...n, data: updater(n.data) } : n,
    );
    set({
      canvas: { ...canvas, nodes: nextNodes },
      dirty: true,
    });
  },

  addLineWorker() {
    const canvas = get().canvas;
    if (!canvas || canvas.template !== 'line') return null;
    // line 模板里 coordinator / aggregator 的 id 是模板工厂硬编码的；
    // 为了兼容用户将来可能重命名（v1 实际不会），通过 role / type 回落寻找。
    const coordinatorNode =
      canvas.nodes.find((n) => n.id === 'coordinator') ??
      canvas.nodes.find((n) => n.data.kind === 'agent' && n.data.role === 'orchestrator');
    const aggregatorNode =
      canvas.nodes.find((n) => n.id === 'aggregator') ??
      canvas.nodes.find((n) => n.type === 'aggregator');
    if (!coordinatorNode || !aggregatorNode) return null;

    const { node, edges } = buildLineWorker(canvas, coordinatorNode.id, aggregatorNode.id);
    set({
      canvas: {
        ...canvas,
        nodes: [...canvas.nodes, node],
        edges: [...canvas.edges, ...edges],
      },
      selectedNodeId: node.id,
      dirty: true,
    });
    return node.id;
  },

  removeLineWorker(nodeId) {
    const canvas = get().canvas;
    if (!canvas || canvas.template !== 'line') return false;
    const target = canvas.nodes.find((n) => n.id === nodeId);
    if (!target) return false;
    if (target.data.kind !== 'agent' || target.data.role !== 'worker') return false;
    // 至少留一个 worker（否则 coordinator 无人可 spawn，编译无意义）
    const workerCount = canvas.nodes.filter(
      (n) => n.data.kind === 'agent' && n.data.role === 'worker',
    ).length;
    if (workerCount <= 1) return false;

    set({
      canvas: {
        ...canvas,
        nodes: canvas.nodes.filter((n) => n.id !== nodeId),
        edges: canvas.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
      },
      // 如果删的正好是当前选中节点，清空选中
      selectedNodeId: get().selectedNodeId === nodeId ? null : get().selectedNodeId,
      dirty: true,
    });
    return true;
  },

  validate() {
    const canvas = get().canvas;
    if (!canvas) return [];
    const errors = validateCanvas(canvas);
    set({ validationErrors: errors });
    return errors;
  },

  dryRun() {
    const canvas = get().canvas;
    if (!canvas) return { ok: false, errors: [] };
    const result = compileCanvas(canvas, get().compileContext);
    set({ validationErrors: result.errors ?? [] });
    return result;
  },

  async save() {
    const canvas = get().canvas;
    const id = get().currentOrchId;
    if (!canvas || !id) throw new Error('No open orchestration to save');

    // Dry Run：validate + compile 必须全过才能落盘
    const compiled = compileCanvas(canvas, get().compileContext);
    set({ validationErrors: compiled.errors ?? [] });
    if (!compiled.ok || !compiled.target) {
      const n = compiled.errors?.length ?? 0;
      throw new Error(`Cannot save: ${n} validation/compile error(s).`);
    }

    // 先写 canvas.json，再写 compiled/；M3 没有跨文件事务，两步顺序保证
    // 即使中间崩了，canvas.json 仍是最新而 compiled/ 可能过时 —— 这种场景
    // 下次 save 会自动重新生成产物，不会产生错误状态。
    await orchestrationIpc.saveCanvas(id, canvas);
    await orchestrationIpc.writeCompiled(id, compiled.target);

    set((s) => ({
      dirty: false,
      list: s.list.map((m) =>
        m.id === id
          ? { ...m, valid: true, updatedAt: new Date().toISOString(), compiledVersion: m.compiledVersion + 1 }
          : m,
      ),
    }));
  },
}));
