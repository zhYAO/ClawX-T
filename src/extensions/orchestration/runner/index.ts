/**
 * Runner 出口。
 *
 * v1 只导出 mock 实现；gatewayRunner 将在 M4b 补充。切换逻辑由 store 决定，
 * 不在这里决策，方便单测/故事书 (storybook) 直接拿 mock 用。
 */
export type {
  NodeRunStatus,
  OrchestrationRunner,
  RunHandle,
  RunHandlers,
  RunInput,
} from './types';
export {
  createMockRunner,
  defaultMockRunner,
  immediateMockRunner,
} from './mock-runner';
