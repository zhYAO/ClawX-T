/**
 * 编译器公共工具
 *
 * 这里的函数**不依赖 Electron**，renderer 与主进程都可引用。
 * 保持纯函数：相同 Canvas 必须得到相同编译产物（方便 diff / cache / 回放）。
 */
import type {
  AgentNodeData,
  Canvas,
  ChannelBinding,
  CompiledAgent,
  CompiledBinding,
} from '../types';

/**
 * 生成 OpenClaw 用的 agent id。
 *
 * v1 先用原始 agentId，不做跨编排命名空间化：原因是
 *   1) OpenClaw 硬约束 agent id ≤ 64 chars，加前缀后容易溢出；
 *   2) M3 只写 `compiled/` 文件，还没真正合并进 `openclaw.json`；
 *   3) M5 要合并时再评估是否需要 hash 前缀或强制重命名。
 *
 * 若未来确定需要命名空间化，只需改这一个函数。
 */
export function toCompiledAgentId(_orchId: string, agentId: string): string {
  return agentId;
}

/**
 * 把画布上的 Agent 节点数据转成 CompiledAgent（纯结构拷贝，不含明文密钥）。
 */
export function toCompiledAgent(
  orchId: string,
  agent: AgentNodeData,
  opts: { systemPromptPatch?: string } = {},
): CompiledAgent {
  // apiKeyRef 必须存在 —— 调用前应已通过 validate；这里做防御式兜底
  const apiKeyRef = agent.model.apiKeyRef?.scope;
  if (!apiKeyRef) {
    throw new Error(
      `toCompiledAgent: agent "${agent.agentId}" missing apiKeyRef (validation should have caught this)`,
    );
  }
  return {
    id: toCompiledAgentId(orchId, agent.agentId),
    displayName: agent.displayName || agent.agentId,
    role: agent.role,
    model: {
      provider: agent.model.provider,
      model: agent.model.model,
      apiKeyRef,
      baseUrl: agent.model.baseUrl,
      temperature: agent.model.temperature,
      maxTokens: agent.model.maxTokens,
      timeout: agent.model.timeout,
    },
    persona: agent.persona,
    tools: agent.tools,
    runtime: agent.runtime,
    ...(opts.systemPromptPatch ? { systemPromptPatch: opts.systemPromptPatch } : {}),
  };
}

/** 把 ChannelBinding[] 转换为编译产物里的 bindings。 */
export function toCompiledBindings(
  orchId: string,
  agentId: string,
  bindings: ChannelBinding[],
): CompiledBinding[] {
  return bindings.map((b) => ({
    agentId: toCompiledAgentId(orchId, agentId),
    channel: b.channel,
    accountLabel: b.accountLabel,
    secrets: Object.fromEntries(
      Object.entries(b.secrets).map(([k, v]) => [k, v.scope]),
    ),
    ...(b.publicFields ? { publicFields: b.publicFields } : {}),
  }));
}

/** 取出画布中的所有 agent 节点数据。 */
export function agentsOf(canvas: Canvas): AgentNodeData[] {
  return canvas.nodes
    .filter((n) => n.data.kind === 'agent')
    .map((n) => n.data as AgentNodeData);
}

/** 取出指定 role 的 agent 节点数据。 */
export function agentsByRole(canvas: Canvas, role: AgentNodeData['role']): AgentNodeData[] {
  return agentsOf(canvas).filter((a) => a.role === role);
}

/**
 * 通过 edges 推导拓扑顺序（Kahn 拓扑排序）。
 * 仅保留 kind==='message' 的边。遇到环会抛错。
 */
export function topologicalOrder(canvas: Canvas): string[] {
  const inDeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of canvas.nodes) {
    inDeg.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of canvas.edges) {
    if (e.kind !== 'message') continue;
    if (!adj.has(e.source) || !inDeg.has(e.target)) continue;
    adj.get(e.source)!.push(e.target);
    inDeg.set(e.target, (inDeg.get(e.target) ?? 0) + 1);
  }
  const queue: string[] = [];
  for (const [id, d] of inDeg) if (d === 0) queue.push(id);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const next of adj.get(id) ?? []) {
      const d = (inDeg.get(next) ?? 0) - 1;
      inDeg.set(next, d);
      if (d === 0) queue.push(next);
    }
  }
  if (order.length !== canvas.nodes.length) {
    throw new Error('Canvas has a cycle or disconnected node set');
  }
  return order;
}

/** YAML 字符串的简易 escape：包含特殊字符时加单引号并转义内部单引号。 */
export function yamlQuote(s: string): string {
  if (/^[A-Za-z0-9_\-./]+$/.test(s) && s.length > 0) return s;
  return `'${s.replace(/'/g, "''")}'`;
}
