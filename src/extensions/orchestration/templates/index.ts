/**
 * v1 四个预设模板。每个模板 = 一个工厂函数，返回初始 Canvas。
 * 对应 PRD §5.4。
 *
 * 模板节点数 v1 固定，不允许扩。用户想要 5 个 Worker 得等 v2。
 */
import type {
  AgentNodeData,
  AggregatorNodeData,
  Canvas,
  CanvasEdge,
  CanvasNode,
  LoopNodeData,
  OutputNodeData,
  TemplateKind,
  TriggerNodeData,
} from '../types';

// ─────────────────────────────────────────────────────────────
// 默认参数工厂
// ─────────────────────────────────────────────────────────────

function defaultAgent(agentId: string, displayName: string, role: AgentNodeData['role']): AgentNodeData {
  return {
    kind: 'agent',
    agentId,
    displayName,
    role,
    model: {
      provider: 'anthropic',
      model: '', // 用户必须自己填；不给默认值，强制走 Validate
    },
    tools: {
      allow: [],
      deny: [],
      execEnabled: false,
      execApproval: 'per-action',
    },
    channelBindings: [],
    runtime: {
      timeoutSec: 60,
      retry: 2,
      backoff: 2,
    },
  };
}

function trigger(type: TriggerNodeData['triggerType'] = 'manual', label = 'Start'): TriggerNodeData {
  return { kind: 'trigger', triggerType: type, label };
}

function aggregator(label = 'Aggregate', strategy: AggregatorNodeData['strategy'] = 'summarize'): AggregatorNodeData {
  return { kind: 'aggregator', label, strategy };
}

function output(label = 'Output'): OutputNodeData {
  return { kind: 'output', label };
}

function loop(label = 'Loop', maxIterations = 5, breakCondition = 'reviewer.approved == true'): LoopNodeData {
  return { kind: 'loop', label, maxIterations, breakCondition };
}

function node(id: string, type: CanvasNode['type'], x: number, y: number, data: CanvasNode['data']): CanvasNode {
  return { id, type, position: { x, y }, data };
}

function edge(id: string, source: string, target: string, kind: CanvasEdge['kind'] = 'message', label?: string): CanvasEdge {
  return { id, source, target, kind, label };
}

// ─────────────────────────────────────────────────────────────
// 1) 🏢 独立职能部门：1 Trigger + 3 Agent
// ─────────────────────────────────────────────────────────────

function independent(orchId: string): Canvas {
  const nodes: CanvasNode[] = [
    node('trigger', 'trigger', 80, 200, trigger('channel', 'Incoming message')),
    node('marketing', 'agent', 360, 80, defaultAgent('marketing', '市场', 'router')),
    node('sales', 'agent', 360, 200, defaultAgent('sales', '销售', 'router')),
    node('support', 'agent', 360, 320, defaultAgent('support', '客服', 'router')),
  ];
  const edges: CanvasEdge[] = [
    edge('e1', 'trigger', 'marketing'),
    edge('e2', 'trigger', 'sales'),
    edge('e3', 'trigger', 'support'),
  ];
  return { orchId, template: 'independent', nodes, edges, topologyLock: 1 };
}

// ─────────────────────────────────────────────────────────────
// 2) 👔 直线管理：1 Trigger + 1 Orchestrator + 3 Worker + 1 Aggregator
// ─────────────────────────────────────────────────────────────

function line(orchId: string): Canvas {
  const nodes: CanvasNode[] = [
    node('trigger', 'trigger', 40, 220, trigger('manual', 'Task')),
    node('coordinator', 'agent', 240, 220, defaultAgent('coordinator', '协调员', 'orchestrator')),
    node('worker_1', 'agent', 500, 80, defaultAgent('worker_1', 'Worker 1', 'worker')),
    node('worker_2', 'agent', 500, 220, defaultAgent('worker_2', 'Worker 2', 'worker')),
    node('worker_3', 'agent', 500, 360, defaultAgent('worker_3', 'Worker 3', 'worker')),
    node('aggregator', 'aggregator', 760, 220, aggregator('Merge results', 'summarize')),
  ];
  const edges: CanvasEdge[] = [
    edge('e1', 'trigger', 'coordinator'),
    // 虚线表示 sessions_spawn 引用，而非真正的消息流
    edge('e2', 'coordinator', 'worker_1', 'reference', 'spawn'),
    edge('e3', 'coordinator', 'worker_2', 'reference', 'spawn'),
    edge('e4', 'coordinator', 'worker_3', 'reference', 'spawn'),
    edge('e5', 'worker_1', 'aggregator'),
    edge('e6', 'worker_2', 'aggregator'),
    edge('e7', 'worker_3', 'aggregator'),
  ];
  return { orchId, template: 'line', nodes, edges, topologyLock: 1 };
}

// ─────────────────────────────────────────────────────────────
// 3) 🏭 流水线：1 Trigger + 3 Agent 串行 + 1 Output
// ─────────────────────────────────────────────────────────────

function pipeline(orchId: string): Canvas {
  const nodes: CanvasNode[] = [
    node('trigger', 'trigger', 40, 200, trigger('manual', 'Start')),
    node('dev', 'agent', 240, 200, defaultAgent('dev', '研发', 'worker')),
    node('qa', 'agent', 460, 200, defaultAgent('qa', 'QA', 'reviewer')),
    node('ops', 'agent', 680, 200, defaultAgent('ops', '运维', 'worker')),
    node('output', 'output', 900, 200, output('Done')),
  ];
  const edges: CanvasEdge[] = [
    edge('e1', 'trigger', 'dev'),
    edge('e2', 'dev', 'qa'),
    edge('e3', 'qa', 'ops'),
    edge('e4', 'ops', 'output'),
  ];
  return { orchId, template: 'pipeline', nodes, edges, topologyLock: 1 };
}

// ─────────────────────────────────────────────────────────────
// 4) 🔄 评审闭环：1 Trigger + 1 Producer + 1 Reviewer + 1 Loop 包裹 + 1 Output
// ─────────────────────────────────────────────────────────────

function reviewLoop(orchId: string): Canvas {
  const nodes: CanvasNode[] = [
    node('trigger', 'trigger', 40, 200, trigger('manual', 'Start')),
    node('producer', 'agent', 240, 140, defaultAgent('producer', '写稿', 'worker')),
    node('reviewer', 'agent', 240, 260, defaultAgent('reviewer', '评审', 'reviewer')),
    node('loop', 'loop', 240, 380, loop('Review loop', 5, 'reviewer.approved == true')),
    node('output', 'output', 520, 200, output('Final')),
  ];
  const edges: CanvasEdge[] = [
    edge('e1', 'trigger', 'producer'),
    edge('e2', 'producer', 'reviewer'),
    edge('e3', 'reviewer', 'producer', 'message', 'revise'),
    edge('e4', 'reviewer', 'output', 'message', 'approved'),
    // loop 节点可视化：虚线挂在 producer/reviewer 下表示它包裹了这一对
    edge('e5', 'loop', 'producer', 'reference', 'wraps'),
    edge('e6', 'loop', 'reviewer', 'reference', 'wraps'),
  ];
  return { orchId, template: 'review-loop', nodes, edges, topologyLock: 1 };
}

// ─────────────────────────────────────────────────────────────
// 模板注册表
// ─────────────────────────────────────────────────────────────

export interface TemplateMeta {
  kind: TemplateKind;
  emoji: string;
  name: { zh: string; en: string };
  tagline: { zh: string; en: string };
  /** 固定节点数，v1 提示给用户用 */
  nodeCount: number;
  /** 编译目标，用于在模板卡片上展示 */
  compileTarget: 'bindings' | 'spawn' | 'workflow' | 'workflow-loop';
  /** 需要的最低 Lobster 版本；null 表示不依赖 Lobster */
  minLobsterVersion: string | null;
  factory(orchId: string): Canvas;
}

export const TEMPLATES: TemplateMeta[] = [
  {
    kind: 'independent',
    emoji: '🏢',
    name: { zh: '独立职能部门', en: 'Independent Departments' },
    tagline: { zh: '市场/销售/客服各管一摊', en: 'Route to independent specialists' },
    nodeCount: 4,
    compileTarget: 'bindings',
    minLobsterVersion: null,
    factory: independent,
  },
  {
    kind: 'line',
    emoji: '👔',
    name: { zh: '直线管理', en: 'Line Management' },
    tagline: { zh: '总监 → 下属', en: 'Orchestrator spawns workers' },
    nodeCount: 6,
    compileTarget: 'spawn',
    minLobsterVersion: null,
    factory: line,
  },
  {
    kind: 'pipeline',
    emoji: '🏭',
    name: { zh: '流水线', en: 'Pipeline' },
    tagline: { zh: '研发 → QA → 运维', en: 'Sequential stages' },
    nodeCount: 5,
    compileTarget: 'workflow',
    minLobsterVersion: '0.4.0',
    factory: pipeline,
  },
  {
    kind: 'review-loop',
    emoji: '🔄',
    name: { zh: '评审闭环', en: 'Review Loop' },
    tagline: { zh: '写稿 ↔ 评审', en: 'Producer ↔ reviewer until approved' },
    nodeCount: 5,
    compileTarget: 'workflow-loop',
    minLobsterVersion: '0.5.0',
    factory: reviewLoop,
  },
];

export function getTemplate(kind: TemplateKind): TemplateMeta | undefined {
  return TEMPLATES.find((t) => t.kind === kind);
}
