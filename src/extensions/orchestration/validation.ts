/**
 * 客户端侧校验（Validate 按钮触发）。
 * 服务端侧会由 compiler 做二次校验；两边规则必须一致，单测覆盖。
 *
 * 对应 PRD §8.3 "校验规则（保存前强制）"。
 */
import type {
  AgentNodeData,
  Canvas,
  CanvasNode,
  ValidationError,
} from './types';

/** OpenClaw 硬要求：小写、字母/数字开头、`[a-z0-9_-]`、≤64 字符 */
const AGENT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export function isValidAgentId(id: string): boolean {
  return AGENT_ID_RE.test(id);
}

function isAgentNode(node: CanvasNode): node is CanvasNode & { data: AgentNodeData } {
  return node.data.kind === 'agent';
}

export function validateCanvas(canvas: Canvas): ValidationError[] {
  const errors: ValidationError[] = [];

  // ─── Trigger 必须有且仅有一个
  const triggers = canvas.nodes.filter((n) => n.type === 'trigger');
  if (triggers.length === 0) {
    errors.push({
      nodeId: null,
      code: 'TRIGGER_MISSING',
      message: 'Canvas must contain exactly one Trigger node.',
    });
  } else if (triggers.length > 1) {
    errors.push({
      nodeId: null,
      code: 'TRIGGER_DUPLICATE',
      message: `Found ${triggers.length} Trigger nodes; only one is allowed.`,
    });
  }

  // ─── Agent 节点校验
  const seenAgentIds = new Set<string>();
  for (const node of canvas.nodes) {
    if (!isAgentNode(node)) continue;
    const data = node.data;

    if (!isValidAgentId(data.agentId)) {
      errors.push({
        nodeId: node.id,
        code: 'AGENT_ID_INVALID',
        field: 'agentId',
        message: `Agent ID "${data.agentId}" 不合法：必须小写、以字母或数字开头、仅含 [a-z0-9_-]、≤64 字符。`,
      });
    }
    if (seenAgentIds.has(data.agentId)) {
      errors.push({
        nodeId: node.id,
        code: 'AGENT_ID_DUPLICATE',
        field: 'agentId',
        message: `Agent ID "${data.agentId}" 在本编排中重复。`,
      });
    } else {
      seenAgentIds.add(data.agentId);
    }

    if (!data.model?.model) {
      errors.push({
        nodeId: node.id,
        code: 'MODEL_MISSING',
        field: 'model.model',
        message: `Agent "${data.displayName || data.agentId}" 未选择模型。`,
      });
    }

    // 非 custom provider 也可能用全局 key；v1 要求每个 agent 都要有自己的 apiKeyRef
    if (!data.model?.apiKeyRef) {
      errors.push({
        nodeId: node.id,
        code: 'API_KEY_MISSING',
        field: 'model.apiKeyRef',
        message: `Agent "${data.displayName || data.agentId}" 未配置 API Key。`,
      });
    }
  }

  // ─── Loop 节点必须有 maxIterations
  for (const node of canvas.nodes) {
    if (node.data.kind === 'loop') {
      if (!node.data.maxIterations || node.data.maxIterations < 1) {
        errors.push({
          nodeId: node.id,
          code: 'LOOP_MAX_MISSING',
          field: 'maxIterations',
          message: 'Loop 节点必须设置 maxIterations ≥ 1。',
        });
      }
    }
  }

  // ─── 直线管理模板：必须至少保留一个 worker
  //     PRD v0.2 §5.4 原本锁死节点数，但用户反馈"直线管理应允许增减"，我们对
  //     line 模板开一个窄口：允许加/删 worker，但仍要求 ≥ 1 个（否则 coordinator
  //     没有下属可以 spawn，编译产物会失效）。
  if (canvas.template === 'line') {
    const workers = canvas.nodes.filter(
      (n) => isAgentNode(n) && n.data.role === 'worker',
    );
    if (workers.length === 0) {
      errors.push({
        nodeId: null,
        code: 'LINE_NO_WORKER',
        message: '直线管理模板必须至少保留一个 Worker 节点。',
      });
    }
  }

  // ─── Channel binding 冲突：同一个 (channel, accountLabel) 只能绑一个 agent
  const bindingSeen = new Map<string, string>(); // key: `channel:accountLabel` → nodeId
  for (const node of canvas.nodes) {
    if (!isAgentNode(node)) continue;
    for (const binding of node.data.channelBindings) {
      const key = `${binding.channel}:${binding.accountLabel}`;
      const owner = bindingSeen.get(key);
      if (owner && owner !== node.id) {
        errors.push({
          nodeId: node.id,
          code: 'CHANNEL_CONFLICT',
          field: 'channelBindings',
          message: `Channel 绑定冲突：${key} 已被另一 agent 占用。`,
        });
      } else {
        bindingSeen.set(key, node.id);
      }
    }
  }

  return errors;
}
