/**
 * 画布组件 — React Flow 只读渲染（对应 PRD §5.1 / §5.2）
 *
 * v1 约束：
 *  - 只允许查看 / 缩放 / 平移 / 点击节点
 *  - 不允许增删节点、改连线、改节点类型
 *
 * React Flow 的原生 props 已足够表达只读：
 *   nodesDraggable=true (允许拖动但不持久化)
 *   nodesConnectable=false
 *   edgesUpdatable=false
 *   deleteKeyCode=null
 */
import { useCallback, useMemo } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  type Node as RfNode,
  type Edge as RfEdge,
  type NodeMouseHandler,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useOrchestrationStore } from '../../store/orchestration-store';
import type { CanvasEdge, CanvasNode } from '../../types';
import { AgentNode, OtherNode } from './CanvasNodes';

// React Flow 12 要求 data 满足 Record<string, unknown>，但我们的 NodeData 是
// discriminated union，不满足索引签名约束。这里用 any 兜底，并在 AgentNode /
// OtherNode 内部再做精确类型断言。
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = any;

const nodeTypes = {
  trigger: OtherNode,
  agent: AgentNode,
  decision: OtherNode,
  loop: OtherNode,
  aggregator: OtherNode,
  output: OtherNode,
};

function toRfNodes(nodes: CanvasNode[], selectedId: string | null): RfNode<AnyRecord>[] {
  return nodes.map((n) => ({
    id: n.id,
    type: n.type,
    position: n.position,
    data: n.data as unknown as AnyRecord,
    selected: n.id === selectedId,
  }));
}

function toRfEdges(edges: CanvasEdge[]): RfEdge[] {
  return edges.map((e) => {
    const style: React.CSSProperties = {};
    if (e.kind === 'reference') style.strokeDasharray = '5 5';
    if (e.kind === 'on-fail') style.stroke = '#ef4444';
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      label: e.label,
      style,
      animated: e.kind === 'message',
    };
  });
}

export function OrchestrationCanvas() {
  const canvas = useOrchestrationStore((s) => s.canvas);
  const selectedId = useOrchestrationStore((s) => s.selectedNodeId);
  const selectNode = useOrchestrationStore((s) => s.selectNode);

  const rfNodes = useMemo(
    () => (canvas ? toRfNodes(canvas.nodes, selectedId) : []),
    [canvas, selectedId],
  );
  const rfEdges = useMemo(() => (canvas ? toRfEdges(canvas.edges) : []), [canvas]);

  const handleNodeClick = useCallback<NodeMouseHandler>(
    (_event, node) => {
      selectNode(node.id);
    },
    [selectNode],
  );

  const handlePaneClick = useCallback(() => {
    selectNode(null);
  }, [selectNode]);

  if (!canvas) {
    return <div className="flex h-full items-center justify-center text-muted-foreground">Loading canvas…</div>;
  }

  return (
    <div className="relative h-full w-full">
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        onNodeClick={handleNodeClick}
        onPaneClick={handlePaneClick}
        // v1 锁定约束（React Flow 12: edgesUpdatable → edgesReconnectable）
        nodesConnectable={false}
        edgesReconnectable={false}
        elementsSelectable
        nodesDraggable
        deleteKeyCode={null}
        // 视觉
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.3}
        maxZoom={1.8}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={16} size={1} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable className="!bg-background/80" />
      </ReactFlow>

      {canvas.topologyLock === 1 && (
        <div className="pointer-events-none absolute bottom-4 left-4 rounded-md border bg-background/80 px-3 py-2 text-[11px] text-muted-foreground shadow-sm backdrop-blur">
          {canvas.template === 'line'
            ? 'ⓘ 直线管理：可在顶部增删 Worker；其它节点及连线锁定'
            : 'ⓘ v1 仅可点击节点编辑参数，不可增删节点或改连线'}
        </div>
      )}
    </div>
  );
}
