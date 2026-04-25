/**
 * Test-dialog runner 合约
 *
 * 这一层把"画布 + 编译产物 + 用户输入"喂给一个执行器，得到一串事件回调，
 * 用来同时驱动：
 *   (a) 测试对话抽屉里的消息流
 *   (b) 画布节点染色（idle/running/done/failed）
 *
 * v1 提供两个实现：
 *   - mockRunner：不连 Gateway，拓扑顺序模拟生命周期事件，便于开发和 e2e
 *   - gatewayRunner（M4b，占位）：通过 gateway:rpc chat.send + 事件订阅对接真正的
 *     OpenClaw；v1 文档明确说"sessions_spawn 非确定性"，所以事件→节点映射
 *     以 sessionKey 前缀匹配为主
 *
 * 核心不变式：
 *   - 执行器不直接写 store；只调回调。store 聚合状态、渲染由 UI 决定。
 *   - 回调必须保证 *每个 nodeId 最终会走到 done 或 failed*，否则节点会一直亮蓝。
 *   - abort() 后允许再发送 onNodeError 收尾，但不能再发 onNodeStart。
 */
import type { Canvas, CompileTarget } from '../types';

/** 画布上一个节点的运行时状态。 */
export type NodeRunStatus = 'idle' | 'running' | 'done' | 'failed';

export interface RunHandlers {
  /** 节点进入 running，UI 应上蓝。 */
  onNodeStart(nodeId: string): void;
  /**
   * 节点产出增量（可选）。v1 不强制实现；UI 不一定展示。
   * 保留此回调是为 gatewayRunner 可转发 assistant delta。
   */
  onNodeDelta?(nodeId: string, delta: string): void;
  /** 节点结束，UI 上绿。finalOutput 可选，便于在调试面板展示中间产物。 */
  onNodeDone(nodeId: string, finalOutput?: string): void;
  /** 节点失败，UI 上红；error 要简短（一行），用户点击节点时再展示详情。 */
  onNodeError(nodeId: string, error: string): void;
  /** 整次运行的最终回复（给抽屉主气泡）。 */
  onFinalMessage(content: string): void;
  /** 运行全部完成。start() 的 Promise 会在此之后 resolve。 */
  onRunDone(): void;
  /** 运行期间出现全局错误（如 Gateway 断线、编译产物不支持）。 */
  onRunError(error: string): void;
}

export interface RunHandle {
  runId: string;
  /** 尝试中止；结束后 runner 应发出至少一个 onRunError 或 onRunDone。 */
  abort(): void;
}

export interface RunInput {
  canvas: Canvas;
  target: CompileTarget;
  prompt: string;
}

/**
 * 执行器接口。**纯 start/abort 两段式**，事件通过 handlers 反馈。
 *
 * 实现必须保证：即使 start 里同步抛错，也要先调 onRunError 再 reject，便于 store
 * 统一走一条错误路径。
 */
export interface OrchestrationRunner {
  /** 开始执行。Promise 在 onRunDone / onRunError 之后 resolve。 */
  start(input: RunInput, handlers: RunHandlers): Promise<RunHandle>;
}
