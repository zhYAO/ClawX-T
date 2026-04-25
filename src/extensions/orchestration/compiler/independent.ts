/**
 * 🏢 独立职能部门 → `bindings` 目标
 *
 * 每个 agent 并列，各自挂自己的 channelBindings。Gateway 拿这份产物直接
 * merge 进 `openclaw.json` 的 `agents.list[]` + `bindings[]` 即可。
 */
import type { BindingsTarget, Canvas } from '../types';
import { agentsOf, toCompiledAgent, toCompiledBindings } from './common';

export function compileIndependent(canvas: Canvas): BindingsTarget {
  const agents = agentsOf(canvas).map((a) => toCompiledAgent(canvas.orchId, a));
  const bindings = agentsOf(canvas).flatMap((a) =>
    toCompiledBindings(canvas.orchId, a.agentId, a.channelBindings),
  );
  return { kind: 'bindings', agents, bindings };
}
