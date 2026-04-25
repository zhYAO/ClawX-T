/**
 * React Flow 自定义节点渲染
 *
 * Agent 节点展示 displayName / role / 状态徽标；
 * 其他节点展示 emoji + label。
 *
 * M4：节点按 test-dialog-store.nodeStatus 染色（idle / running / done / failed）。
 * running 闪蓝环，done 绿环，failed 红环 + tooltip 显示错误。
 */
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Bot, Zap, Split, Repeat2, Layers, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { NodeData } from '../../types';
import { useTestDialogStore } from '../../store/test-dialog-store';
import type { NodeRunStatus } from '../../runner';

const KIND_META: Record<
  NodeData['kind'],
  { icon: React.ElementType; color: string; label: string }
> = {
  trigger: { icon: Zap, color: 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30', label: 'Trigger' },
  agent: { icon: Bot, color: 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/30', label: 'Agent' },
  decision: { icon: Split, color: 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/30', label: 'Decision' },
  loop: { icon: Repeat2, color: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border-indigo-500/30', label: 'Loop' },
  aggregator: { icon: Layers, color: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30', label: 'Aggregator' },
  output: { icon: ArrowRight, color: 'bg-slate-500/10 text-slate-700 dark:text-slate-400 border-slate-500/30', label: 'Output' },
};

/**
 * 运行态环 + 背景。idle 为空字符串（用 KIND_META 的默认色）；其它状态覆盖一个
 * 外发光圈，不改内部底色，保证 role 颜色仍然可读。
 */
const RUN_STATUS_CLASS: Record<NodeRunStatus, string> = {
  idle: '',
  running: 'ring-2 ring-blue-500 ring-offset-2 ring-offset-background animate-pulse',
  done: 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-background',
  failed: 'ring-2 ring-red-500 ring-offset-2 ring-offset-background',
};

function useNodeRunState(nodeId: string): {
  status: NodeRunStatus;
  error: string | null;
} {
  const status = useTestDialogStore(
    (s) => s.nodeStatus[nodeId] ?? 'idle',
  );
  const error = useTestDialogStore((s) => s.nodeErrors[nodeId] ?? null);
  return { status, error };
}

export function AgentNode({ id, data, selected }: NodeProps) {
  const d = data as unknown as Extract<NodeData, { kind: 'agent' }>;
  const meta = KIND_META.agent;
  const Icon = meta.icon;
  const { status, error } = useNodeRunState(id);

  const hasKey = Boolean(d.model?.apiKeyRef);
  const hasModel = Boolean(d.model?.model);

  return (
    <div
      className={cn(
        'min-w-[160px] rounded-lg border bg-background px-3 py-2 shadow-sm transition',
        meta.color,
        // 运行态优先；没有运行态时再应用 selected 的高亮环
        RUN_STATUS_CLASS[status] ||
          (selected && 'ring-2 ring-primary ring-offset-2 ring-offset-background'),
      )}
      title={status === 'failed' && error ? `运行失败：${error}` : undefined}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2" />
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">
            {d.displayName || d.agentId}
          </div>
          <div className="truncate text-[10px] uppercase tracking-wider opacity-70">
            {d.role}
          </div>
          <div className="mt-1 flex items-center gap-1">
            <span
              title={hasModel ? d.model.model : 'no model'}
              className={cn(
                'inline-flex h-1.5 w-1.5 rounded-full',
                hasModel ? 'bg-emerald-500' : 'bg-red-500',
              )}
            />
            <span
              title={hasKey ? 'API key set' : 'no api key'}
              className={cn(
                'inline-flex h-1.5 w-1.5 rounded-full',
                hasKey ? 'bg-emerald-500' : 'bg-red-500',
              )}
            />
            <span className="ml-auto text-[9px] opacity-60">{d.agentId}</span>
          </div>
        </div>
      </div>
      <Handle type="source" position={Position.Right} className="!h-2 !w-2" />
    </div>
  );
}

export function OtherNode({ id, data, selected, type }: NodeProps) {
  const d = data as unknown as Exclude<NodeData, { kind: 'agent' }>;
  const kind = (type ?? d.kind) as NodeData['kind'];
  const meta = KIND_META[kind];
  const Icon = meta.icon;
  const label = 'label' in d ? d.label : meta.label;
  const { status, error } = useNodeRunState(id);

  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-lg border bg-background px-3 py-2 shadow-sm',
        meta.color,
        RUN_STATUS_CLASS[status] ||
          (selected && 'ring-2 ring-primary ring-offset-2 ring-offset-background'),
      )}
      title={status === 'failed' && error ? `运行失败：${error}` : undefined}
    >
      <Handle type="target" position={Position.Left} className="!h-2 !w-2" />
      <Icon className="h-4 w-4" />
      <div className="text-xs font-medium">{label}</div>
      <Handle type="source" position={Position.Right} className="!h-2 !w-2" />
    </div>
  );
}
