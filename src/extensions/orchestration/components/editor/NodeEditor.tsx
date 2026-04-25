/**
 * 右栏节点编辑面板（对应 PRD §6）
 *
 * 只对 Agent 节点开放编辑。其他节点类型（Trigger/Decision/Loop/Aggregator/Output）
 * 在 v1 仅展示只读信息；Loop 例外：maxIterations 需要可调。
 *
 * 折叠分组：Basic / Model / Persona / Tools / Channel / Runtime
 * 默认只展开 Basic + Model。
 */
import { useMemo } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { useOrchestrationStore } from '../../store/orchestration-store';
import { buildSecretScope } from '../../ipc/client';
import { isValidAgentId } from '../../validation';
import type {
  AgentNodeData,
  ChannelBinding,
  LoopNodeData,
  NodeData,
  SecretRef,
} from '../../types';
import { CollapsibleSection } from './CollapsibleSection';
import { SecretInput } from './SecretInput';

const PROVIDER_OPTIONS: AgentNodeData['model']['provider'][] = [
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'custom',
];

const ROLE_OPTIONS: AgentNodeData['role'][] = [
  'orchestrator',
  'worker',
  'reviewer',
  'aggregator',
  'router',
];

export function NodeEditor() {
  const orchId = useOrchestrationStore((s) => s.currentOrchId);
  const selectedId = useOrchestrationStore((s) => s.selectedNodeId);
  const canvas = useOrchestrationStore((s) => s.canvas);
  const updateNodeData = useOrchestrationStore((s) => s.updateNodeData);
  const clearSelection = useOrchestrationStore((s) => s.selectNode);
  const validationErrors = useOrchestrationStore((s) => s.validationErrors);

  const node = useMemo(
    () => canvas?.nodes.find((n) => n.id === selectedId) ?? null,
    [canvas, selectedId],
  );

  if (!node) {
    return (
      <div className="flex h-full flex-col items-center justify-center text-center text-sm text-muted-foreground">
        <div className="max-w-[220px] space-y-2 px-6">
          <p>点击画布上的节点开始编辑。</p>
          <p className="text-[11px]">v1 仅支持编辑节点参数；不能增删节点或改连线。</p>
        </div>
      </div>
    );
  }

  const errorsForNode = validationErrors.filter((e) => e.nodeId === node.id);

  const header = (
    <div className="flex items-center justify-between border-b bg-background/60 px-4 py-3">
      <div>
        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
          {node.type}
        </div>
        <div className="text-sm font-medium">
          {node.data.kind === 'agent' ? node.data.displayName || node.data.agentId : node.data.label}
        </div>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        onClick={() => clearSelection(null)}
      >
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );

  if (node.data.kind === 'agent') {
    return (
      <div className="flex h-full flex-col">
        {header}
        {errorsForNode.length > 0 && (
          <div className="border-b bg-red-500/10 px-4 py-2 text-xs text-red-700 dark:text-red-300">
            <div className="flex items-center gap-1 font-medium">
              <AlertCircle className="h-3.5 w-3.5" /> {errorsForNode.length} 个问题
            </div>
            <ul className="mt-1 space-y-0.5">
              {errorsForNode.map((e, i) => (
                <li key={i}>· {e.message}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex-1 overflow-y-auto">
          <AgentFormSections
            orchId={orchId ?? ''}
            data={node.data}
            onChange={(next) => updateNodeData(node.id, () => next)}
          />
        </div>
      </div>
    );
  }

  if (node.data.kind === 'loop') {
    return (
      <div className="flex h-full flex-col">
        {header}
        <div className="p-4 space-y-3">
          <LoopForm
            data={node.data}
            onChange={(next) => updateNodeData(node.id, () => next)}
          />
        </div>
      </div>
    );
  }

  // 其他类型节点 — 只读
  return (
    <div className="flex h-full flex-col">
      {header}
      <div className="p-4 text-xs text-muted-foreground">
        <p className="mb-2">此节点类型在 v1 为只读。</p>
        <pre className="rounded bg-muted/40 p-2 font-mono text-[10px]">
          {JSON.stringify(node.data, null, 2)}
        </pre>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Agent 节点表单：分组渲染
// ─────────────────────────────────────────────────────────────

interface AgentFormProps {
  orchId: string;
  data: AgentNodeData;
  onChange(next: AgentNodeData): void;
}

function AgentFormSections({ orchId, data, onChange }: AgentFormProps) {
  const patch = (p: Partial<AgentNodeData>) => onChange({ ...data, ...p });

  return (
    <div>
      <CollapsibleSection title="Basic" defaultOpen>
        <div className="space-y-2">
          <Label>Agent ID</Label>
          <Input
            value={data.agentId}
            onChange={(e) => patch({ agentId: e.target.value })}
            placeholder="researcher_1"
          />
          <p className="text-[10px] text-muted-foreground">
            小写 · [a-z0-9_-] · ≤64 字符 · 字母或数字开头
            {!isValidAgentId(data.agentId) && (
              <span className="ml-2 text-red-500">(当前不合法)</span>
            )}
          </p>
        </div>

        <div className="space-y-2">
          <Label>显示名</Label>
          <Input
            value={data.displayName}
            onChange={(e) => patch({ displayName: e.target.value })}
          />
        </div>

        <div className="space-y-2">
          <Label>角色</Label>
          <Select
            value={data.role}
            onChange={(e) => patch({ role: e.target.value as AgentNodeData['role'] })}
          >
            {ROLE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </Select>
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Model" defaultOpen>
        <div className="space-y-2">
          <Label>Provider</Label>
          <Select
            value={data.model.provider}
            onChange={(e) =>
              patch({
                model: {
                  ...data.model,
                  provider: e.target.value as AgentNodeData['model']['provider'],
                },
              })
            }
          >
            {PROVIDER_OPTIONS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </Select>
        </div>

        <div className="space-y-2">
          <Label>Model</Label>
          <Input
            value={data.model.model}
            onChange={(e) => patch({ model: { ...data.model, model: e.target.value } })}
            placeholder={
              data.model.provider === 'anthropic'
                ? 'claude-sonnet-4-6'
                : data.model.provider === 'openai'
                  ? 'gpt-4o'
                  : 'model-id'
            }
          />
        </div>

        {data.model.provider === 'custom' && (
          <div className="space-y-2">
            <Label>Base URL</Label>
            <Input
              value={data.model.baseUrl ?? ''}
              onChange={(e) => patch({ model: { ...data.model, baseUrl: e.target.value } })}
              placeholder="https://api.example.com/v1"
            />
          </div>
        )}

        <div className="space-y-2">
          <Label>API Key</Label>
          <SecretInput
            scope={buildSecretScope(orchId, data.agentId || 'unknown', `${data.model.provider}-apiKey`)}
            value={data.model.apiKeyRef}
            onChange={(ref: SecretRef | undefined) =>
              patch({ model: { ...data.model, apiKeyRef: ref } })
            }
          />
          <p className="text-[10px] text-muted-foreground">
            密钥经 IPC 存主进程 keychain，renderer 只保留指纹。
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Temperature</Label>
            <Input
              type="number"
              step={0.1}
              min={0}
              max={2}
              value={data.model.temperature ?? ''}
              onChange={(e) =>
                patch({
                  model: {
                    ...data.model,
                    temperature: e.target.value ? Number(e.target.value) : undefined,
                  },
                })
              }
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Max tokens</Label>
            <Input
              type="number"
              min={1}
              value={data.model.maxTokens ?? ''}
              onChange={(e) =>
                patch({
                  model: {
                    ...data.model,
                    maxTokens: e.target.value ? Number(e.target.value) : undefined,
                  },
                })
              }
            />
          </div>
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Persona (SOUL.md / AGENTS.md / USER.md)">
        <div className="space-y-2">
          <Label className="text-xs">SOUL.md</Label>
          <Textarea
            rows={4}
            value={data.persona?.soul ?? ''}
            onChange={(e) =>
              patch({ persona: { ...data.persona, soul: e.target.value } })
            }
            placeholder="你是一个专注于 LLM 路由的研究员……"
          />
        </div>
        <div className="space-y-2">
          <Label className="text-xs">AGENTS.md</Label>
          <Textarea
            rows={3}
            value={data.persona?.agents ?? ''}
            onChange={(e) =>
              patch({ persona: { ...data.persona, agents: e.target.value } })
            }
          />
        </div>
        <div className="space-y-2">
          <Label className="text-xs">USER.md</Label>
          <Textarea
            rows={3}
            value={data.persona?.user ?? ''}
            onChange={(e) =>
              patch({ persona: { ...data.persona, user: e.target.value } })
            }
          />
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Tools">
        <div className="flex items-center justify-between">
          <Label className="text-xs">exec 工具</Label>
          <Switch
            checked={data.tools.execEnabled}
            onCheckedChange={(v) =>
              patch({ tools: { ...data.tools, execEnabled: v } })
            }
          />
        </div>
        {data.tools.execEnabled && (
          <div className="space-y-2">
            <Label className="text-xs">Approval mode</Label>
            <Select
              value={data.tools.execApproval}
              onChange={(e) =>
                patch({
                  tools: {
                    ...data.tools,
                    execApproval: e.target.value as AgentNodeData['tools']['execApproval'],
                  },
                })
              }
            >
              <option value="never">never</option>
              <option value="per-action">per-action</option>
              <option value="per-session">per-session</option>
            </Select>
          </div>
        )}
        <div className="space-y-2">
          <Label className="text-xs">Allow list（逗号分隔）</Label>
          <Input
            value={data.tools.allow.join(', ')}
            onChange={(e) =>
              patch({
                tools: {
                  ...data.tools,
                  allow: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                },
              })
            }
            placeholder="read_file, write_file, web_search"
          />
        </div>
        <div className="space-y-2">
          <Label className="text-xs">Deny list（逗号分隔）</Label>
          <Input
            value={data.tools.deny.join(', ')}
            onChange={(e) =>
              patch({
                tools: {
                  ...data.tools,
                  deny: e.target.value.split(',').map((s) => s.trim()).filter(Boolean),
                },
              })
            }
          />
        </div>
      </CollapsibleSection>

      <CollapsibleSection title="Channel 绑定" badge={
        data.channelBindings.length > 0 ? (
          <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">
            {data.channelBindings.length}
          </span>
        ) : null
      }>
        <ChannelBindingList
          orchId={orchId}
          agentId={data.agentId}
          bindings={data.channelBindings}
          onChange={(next) => patch({ channelBindings: next })}
        />
      </CollapsibleSection>

      <CollapsibleSection title="Runtime">
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label className="text-xs">Timeout (s)</Label>
            <Input
              type="number"
              min={1}
              value={data.runtime.timeoutSec}
              onChange={(e) =>
                patch({ runtime: { ...data.runtime, timeoutSec: Number(e.target.value || 60) } })
              }
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Retry</Label>
            <Input
              type="number"
              min={0}
              value={data.runtime.retry}
              onChange={(e) =>
                patch({ runtime: { ...data.runtime, retry: Number(e.target.value || 0) } })
              }
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Backoff</Label>
            <Input
              type="number"
              step={0.1}
              min={1}
              value={data.runtime.backoff}
              onChange={(e) =>
                patch({ runtime: { ...data.runtime, backoff: Number(e.target.value || 2) } })
              }
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Max tokens</Label>
            <Input
              type="number"
              min={1}
              value={data.runtime.maxTokens ?? ''}
              onChange={(e) =>
                patch({
                  runtime: {
                    ...data.runtime,
                    maxTokens: e.target.value ? Number(e.target.value) : undefined,
                  },
                })
              }
            />
          </div>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Max cost (USD)</Label>
          <Input
            type="number"
            step={0.01}
            min={0}
            value={data.runtime.maxCostUsd ?? ''}
            onChange={(e) =>
              patch({
                runtime: {
                  ...data.runtime,
                  maxCostUsd: e.target.value ? Number(e.target.value) : undefined,
                },
              })
            }
          />
          <p className="text-[10px] text-muted-foreground">
            单次执行超过即自动中止。
          </p>
        </div>
      </CollapsibleSection>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Channel binding 子表单（v1 只做基本的 add/remove，字段细节简化）
// ─────────────────────────────────────────────────────────────

const CHANNEL_SECRETS: Record<ChannelBinding['channel'], string[]> = {
  wechat: [],
  whatsapp: ['token'],
  telegram: ['botToken'],
  slack: ['appToken', 'botToken', 'signingSecret'],
  discord: ['publicKey', 'botToken'],
  feishu: ['appKey', 'appSecret', 'verificationToken'],
  dingtalk: ['appKey', 'appSecret', 'verificationToken'],
  webhook: ['hmacSecret'],
};

function ChannelBindingList({
  orchId,
  agentId,
  bindings,
  onChange,
}: {
  orchId: string;
  agentId: string;
  bindings: ChannelBinding[];
  onChange(next: ChannelBinding[]): void;
}) {
  const add = () => {
    const id = Math.random().toString(36).slice(2, 8);
    onChange([
      ...bindings,
      {
        id,
        channel: 'slack',
        accountLabel: 'new-binding',
        secrets: {},
      },
    ]);
  };

  const update = (id: string, patch: Partial<ChannelBinding>) => {
    onChange(bindings.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const remove = (id: string) => {
    onChange(bindings.filter((b) => b.id !== id));
  };

  return (
    <div className="space-y-3">
      {bindings.length === 0 && (
        <p className="text-[11px] text-muted-foreground">
          还没有绑定。单个 agent 可绑定多个 channel 账号。
        </p>
      )}
      {bindings.map((b) => (
        <div key={b.id} className="rounded-md border p-3 space-y-2">
          <div className="flex items-center justify-between">
            <Select
              value={b.channel}
              onChange={(e) =>
                update(b.id, {
                  channel: e.target.value as ChannelBinding['channel'],
                  secrets: {},
                })
              }
            >
              {Object.keys(CHANNEL_SECRETS).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => remove(b.id)}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">账号名</Label>
            <Input
              value={b.accountLabel}
              onChange={(e) => update(b.id, { accountLabel: e.target.value })}
              placeholder="workspace-name"
            />
          </div>
          {CHANNEL_SECRETS[b.channel].map((secretKey) => (
            <div key={secretKey} className="space-y-1">
              <Label className="text-xs">{secretKey}</Label>
              <SecretInput
                scope={buildSecretScope(
                  orchId,
                  agentId || 'unknown',
                  `${b.channel}-${b.id}-${secretKey}`,
                )}
                value={b.secrets[secretKey]}
                onChange={(ref) => {
                  const nextSecrets = { ...b.secrets };
                  if (ref) nextSecrets[secretKey] = ref;
                  else delete nextSecrets[secretKey];
                  update(b.id, { secrets: nextSecrets });
                }}
              />
            </div>
          ))}
        </div>
      ))}
      <Button variant="outline" size="sm" onClick={add}>
        + 添加绑定
      </Button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────
// Loop 节点表单（v1 唯一可编辑的非 Agent 节点）
// ─────────────────────────────────────────────────────────────

function LoopForm({ data, onChange }: { data: LoopNodeData; onChange(next: LoopNodeData): void }) {
  return (
    <>
      <div className="space-y-2">
        <Label>Label</Label>
        <Input value={data.label} onChange={(e) => onChange({ ...data, label: e.target.value })} />
      </div>
      <div className="space-y-2">
        <Label>Max iterations</Label>
        <Input
          type="number"
          min={1}
          max={50}
          value={data.maxIterations}
          onChange={(e) =>
            onChange({ ...data, maxIterations: Number(e.target.value || 1) })
          }
        />
      </div>
      <div className="space-y-2">
        <Label>Break condition (expr)</Label>
        <Input
          value={data.breakCondition}
          onChange={(e) => onChange({ ...data, breakCondition: e.target.value })}
          placeholder="reviewer.approved == true"
        />
      </div>
    </>
  );
}

// 避免未使用 NodeData 类型导入被 tsc 警告
export type _NodeDataRef = NodeData;
