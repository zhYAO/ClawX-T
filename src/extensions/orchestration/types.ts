/**
 * Orchestration types
 *
 * 对应 PRD §5 (节点类型) / §6 (节点编辑) / §8 (技术方案)。
 *
 * 核心不变式：
 *  1. 画布 (Canvas) 与编译产物 (Compiled) 分离 — PRD §8.2
 *     Canvas 是用户编辑的原貌；Compiled 是喂给 Gateway 的东西。
 *     未来若 OpenClaw 出 team_* 原生工具，只改 compiler，用户数据零迁移。
 *  2. API Key 不进入 store — PRD §8.5
 *     只存 keychain scope 字符串（如 "clawx:orch:<orchId>:<agentId>:<provider>"），
 *     运行时由主进程即取即用。
 *  3. v1 拓扑锁死 — PRD §5.2
 *     用户只能改节点参数，不能增删节点或改连线。
 */

// ─────────────────────────────────────────────────────────────
// 节点类型
// ─────────────────────────────────────────────────────────────

export type NodeKind =
  | 'trigger'      // ⚡ 起点
  | 'agent'        // 🤖 核心可编辑对象
  | 'decision'     // 🔀 条件分支
  | 'loop'         // 🔁 循环容器
  | 'aggregator'   // 📥 汇总
  | 'output';      // 📤 终点

export type AgentRole =
  | 'orchestrator'
  | 'worker'
  | 'reviewer'
  | 'aggregator'
  | 'router';

export type EdgeKind =
  | 'message'      // 实线：消息传递
  | 'reference'    // 虚线：仅引用
  | 'on-fail';     // 红线：失败路径

export type TemplateKind =
  | 'independent'  // 🏢 独立职能部门 → bindings
  | 'line'         // 👔 直线管理 → sessions_spawn
  | 'pipeline'     // 🏭 流水线 → Lobster workflow
  | 'review-loop'; // 🔄 评审闭环 → Lobster workflow + loop

// ─────────────────────────────────────────────────────────────
// Agent 节点数据（可编辑）
// ─────────────────────────────────────────────────────────────

/**
 * 密钥引用。**永远不存明文 value**，只存 keychain scope 字符串。
 * PRD §8.5: "API Key / APP Secret 从不进入 Zustand store"
 */
export interface SecretRef {
  /** keychain scope，格式: `clawx:orch:<orchId>:<agentId>:<purpose>` */
  scope: string;
  /** UI 指纹展示，如 "***abc"。由主进程在写入时生成并返回。 */
  fingerprint: string;
}

export interface ModelConfig {
  provider: 'anthropic' | 'openai' | 'google' | 'deepseek' | 'custom';
  /** 具体模型 ID，由前端根据 provider 动态加载列表 */
  model: string;
  /** 仅 provider === 'custom' 有意义 */
  baseUrl?: string;
  /** API Key 的 keychain 引用，而非明文 */
  apiKeyRef?: SecretRef;
  /** 覆盖全局默认值 */
  temperature?: number;
  maxTokens?: number;
  /** 单位秒 */
  timeout?: number;
}

export interface PersonaConfig {
  /** 落盘到 workspace 的 SOUL.md */
  soul?: string;
  agents?: string;
  user?: string;
}

export interface ToolsConfig {
  /** allow list 高优先 */
  allow: string[];
  deny: string[];
  /** exec 工具是否可用 */
  execEnabled: boolean;
  /** approval 模式：never / perAction / perSession */
  execApproval: 'never' | 'per-action' | 'per-session';
}

/** 每个 Channel 绑定条目。PRD §6.4 */
export interface ChannelBinding {
  /** 绑定 id，前端生成 */
  id: string;
  channel:
    | 'wechat'
    | 'whatsapp'
    | 'telegram'
    | 'slack'
    | 'discord'
    | 'feishu'
    | 'dingtalk'
    | 'webhook';
  /** 账号显示名（对用户可见），如 Slack 工作区名 */
  accountLabel: string;
  /** channel 所需密钥全部是 SecretRef，绝不存明文 */
  secrets: Record<string, SecretRef>;
  /** 非机密字段，如 Slack App ID、WebHook URL */
  publicFields?: Record<string, string>;
}

export interface RuntimeConfig {
  /** 单位秒，默认 60 */
  timeoutSec: number;
  retry: number;
  /** 退避倍数，默认 2 */
  backoff: number;
  /** 单次执行 token 上限 */
  maxTokens?: number;
  /** 单次执行 USD 成本上限 */
  maxCostUsd?: number;
  /** 允许看到的上游节点 id 白名单（多节点场景） */
  upstreamWhitelist?: string[];
}

/** Agent 节点数据体。这是用户在右栏编辑的全部字段。 */
export interface AgentNodeData {
  kind: 'agent';
  /** OpenClaw 硬要求：[a-z0-9_-]、小写、≤64 字符、字母/数字开头 */
  agentId: string;
  displayName: string;
  /** 基于 agentId 自动生成，用户可替换 */
  avatarDataUrl?: string;
  role: AgentRole;
  model: ModelConfig;
  persona?: PersonaConfig;
  tools: ToolsConfig;
  /** 一个 agent 可绑定多个 Channel 账号 */
  channelBindings: ChannelBinding[];
  runtime: RuntimeConfig;
}

// 其他节点类型：v1 仅展示不可编辑，数据很薄
export interface TriggerNodeData {
  kind: 'trigger';
  /** 触发器类型 */
  triggerType: 'manual' | 'channel' | 'cron' | 'webhook';
  label: string;
}

export interface DecisionNodeData {
  kind: 'decision';
  label: string;
  /** v1 内置条件，不暴露给用户 */
  condition: string;
}

export interface LoopNodeData {
  kind: 'loop';
  label: string;
  maxIterations: number;
  /** 终止条件表达式，v1 由模板注入 */
  breakCondition: string;
}

export interface AggregatorNodeData {
  kind: 'aggregator';
  label: string;
  strategy: 'concat' | 'vote' | 'summarize';
}

export interface OutputNodeData {
  kind: 'output';
  label: string;
}

export type NodeData =
  | AgentNodeData
  | TriggerNodeData
  | DecisionNodeData
  | LoopNodeData
  | AggregatorNodeData
  | OutputNodeData;

// ─────────────────────────────────────────────────────────────
// Canvas：React Flow 序列化格式
// ─────────────────────────────────────────────────────────────

export interface CanvasNode {
  id: string;
  type: NodeKind;
  position: { x: number; y: number };
  data: NodeData;
}

export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
  kind: EdgeKind;
  /** 可选 label，例如 "approved" / "rejected" */
  label?: string;
}

/** 一个编排的完整画布状态 */
export interface Canvas {
  orchId: string;
  template: TemplateKind;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  /**
   * 拓扑锁版本。v1 全部为 1，表示禁止增删节点或改连线。
   * v2 允许自定义拓扑时降级为 0，编辑器会解锁增删功能。
   */
  topologyLock: 0 | 1;
}

// ─────────────────────────────────────────────────────────────
// 编排元数据（index.json 使用）
// ─────────────────────────────────────────────────────────────

export interface OrchestrationMeta {
  id: string;
  name: string;
  template: TemplateKind;
  description?: string;
  createdAt: string;
  updatedAt: string;
  /** 是否已通过 Validate */
  valid: boolean;
  /** 当前编译产物版本（每次保存递增） */
  compiledVersion: number;
}

// ─────────────────────────────────────────────────────────────
// 编译产物
// ─────────────────────────────────────────────────────────────

/**
 * 编译产物里的单个 agent。与 OpenClaw `agents.list[]` 的形状尽量对齐，
 * 方便 M5 做 `openclaw.json` patch 时直接合并。
 *
 * 注意：`apiKeyRef` 是 keychain scope 字符串，**不含明文**。主进程组装
 * 真正请求前会即取即用。
 */
export interface CompiledAgent {
  id: string;
  displayName: string;
  role: AgentRole;
  model: {
    provider: ModelConfig['provider'];
    model: string;
    apiKeyRef: string;
    baseUrl?: string;
    temperature?: number;
    maxTokens?: number;
    timeout?: number;
  };
  persona?: PersonaConfig;
  tools: ToolsConfig;
  runtime: RuntimeConfig;
  /** 由编译器生成的 system prompt 片段（如 line 模板的 spawn 引导）。 */
  systemPromptPatch?: string;
}

/** Channel 绑定的编译产物，对应 openclaw.json `bindings[]` 条目。 */
export interface CompiledBinding {
  agentId: string;
  channel: ChannelBinding['channel'];
  accountLabel: string;
  /** secret key → keychain scope 映射。明文不入产物。 */
  secrets: Record<string, string>;
  publicFields?: Record<string, string>;
}

/** 🏢 独立职能：纯 bindings 合并。 */
export interface BindingsTarget {
  kind: 'bindings';
  agents: CompiledAgent[];
  bindings: CompiledBinding[];
}

/** 👔 直线管理：一个 orchestrator + N workers，用 sessions_spawn。 */
export interface SpawnTarget {
  kind: 'spawn';
  orchestrator: CompiledAgent;
  workers: CompiledAgent[];
  aggregator: { strategy: AggregatorNodeData['strategy'] };
  /** 注入到 orchestrator 的 system prompt，告诉它可 spawn 哪些子 agent。 */
  systemPromptPatch: string;
}

/** Lobster workflow 的一个 step（流水线节点）。 */
export interface WorkflowStep {
  id: string;
  agent: string;
  /** Jinja-ish 表达式，由编译器生成。 */
  input: string;
}

/** 🏭 流水线 / 🔄 评审闭环：生成 Lobster YAML。 */
export interface WorkflowTarget {
  kind: 'workflow' | 'workflow-loop';
  /** 完整 YAML 文本，可直接写盘。 */
  yaml: string;
  minLobsterVersion: string;
  /** 结构化形式，便于测试与未来 diff。 */
  agents: CompiledAgent[];
  steps?: WorkflowStep[];
  loop?: {
    maxIterations: number;
    breakCondition: string;
    body: WorkflowStep[];
  };
}

export type CompileTarget = BindingsTarget | SpawnTarget | WorkflowTarget;

export interface CompileResult {
  ok: boolean;
  target?: CompileTarget;
  errors?: ValidationError[];
}

// ─────────────────────────────────────────────────────────────
// 校验错误
// ─────────────────────────────────────────────────────────────

export interface ValidationError {
  /** 哪个节点/哪条边出错；若 scope 是整个编排则为 null */
  nodeId: string | null;
  edgeId?: string;
  code: ValidationCode;
  message: string;
  /** 指引用户去哪个字段修复 */
  field?: string;
}

export type ValidationCode =
  | 'AGENT_ID_INVALID'
  | 'AGENT_ID_DUPLICATE'
  | 'MODEL_MISSING'
  | 'API_KEY_MISSING'
  | 'CHANNEL_CONFLICT'
  | 'LOOP_MAX_MISSING'
  | 'LOBSTER_VERSION_TOO_LOW'
  | 'TRIGGER_MISSING'
  | 'TRIGGER_DUPLICATE'
  /** 直线管理模板必须保留 ≥ 1 个 worker — v1 唯一开放增删的模板 */
  | 'LINE_NO_WORKER';
