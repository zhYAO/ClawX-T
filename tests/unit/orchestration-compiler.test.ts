/**
 * Orchestration Compiler 黄金样本单测 —— M3 交付物
 *
 * 每个模板一组 case，验证：
 *   - 产物 kind / agent 数 / binding 数 / step 数
 *   - YAML 文本包含关键字段（按顺序 / 循环结构）
 *   - 明文密钥不外泄（产物里只应见 scope，绝不见 value）
 *   - 版本门槛（Lobster 版本过低 → errors，高于等于 → ok）
 */
import { describe, expect, it } from 'vitest';
import {
  getTemplate,
  TEMPLATES,
} from '@/extensions/orchestration/templates';
import { compileCanvas, cmpVersion } from '@/extensions/orchestration/compiler';
import type {
  AgentNodeData,
  Canvas,
  CompileTarget,
  TemplateKind,
} from '@/extensions/orchestration/types';

// ─── 测试工具：给模板画布填满必要字段，让它能通过 validate ───────────────

/** 为每个 agent 节点注入合法 model + apiKeyRef。 */
function hydrate(canvas: Canvas): Canvas {
  const nodes = canvas.nodes.map((n) => {
    if (n.data.kind !== 'agent') return n;
    const data = n.data as AgentNodeData;
    return {
      ...n,
      data: {
        ...data,
        model: {
          ...data.model,
          model: 'claude-sonnet-test',
          apiKeyRef: {
            scope: `clawx:orch:${canvas.orchId}:${data.agentId}:anthropic-apiKey`,
            fingerprint: '***abc',
          },
        },
      } as AgentNodeData,
    };
  });
  return { ...canvas, nodes };
}

function buildCanvas(kind: TemplateKind, orchId = `${kind}-test-0001`): Canvas {
  const tmpl = getTemplate(kind);
  if (!tmpl) throw new Error(`unknown template ${kind}`);
  return hydrate(tmpl.factory(orchId));
}

/** 断言一个 CompileTarget 序列化后不含任何真正的密钥明文。 */
function assertNoPlaintextSecrets(target: CompileTarget): void {
  const serialized = JSON.stringify(target);
  // fingerprint 允许进入产物（仅指纹），但原始密钥字段名不应出现
  expect(serialized).not.toMatch(/"value"\s*:/);
  // SecretRef 对象不应整体进入产物（明文 fingerprint 以外的字段组合）
  expect(serialized).not.toMatch(/fingerprint.*value|value.*fingerprint/);
}

// ─────────────────────────────────────────────────────────────────────────
describe('compileCanvas · 🏢 independent', () => {
  it('编译为 bindings target，agents 全量输出，v1 bindings 为空', () => {
    const canvas = buildCanvas('independent');
    const result = compileCanvas(canvas);

    expect(result.ok).toBe(true);
    expect(result.errors ?? []).toEqual([]);
    expect(result.target?.kind).toBe('bindings');

    if (result.target?.kind !== 'bindings') throw new Error('narrow');
    expect(result.target.agents).toHaveLength(3);
    expect(result.target.agents.map((a) => a.id).sort()).toEqual([
      'marketing',
      'sales',
      'support',
    ]);
    // 模板里没有 channel 绑定 → bindings 为空数组
    expect(result.target.bindings).toEqual([]);
    assertNoPlaintextSecrets(result.target);
  });

  it('apiKeyRef 以 scope 字符串形式落产物（不是明文 SecretRef）', () => {
    const canvas = buildCanvas('independent');
    const result = compileCanvas(canvas);
    if (result.target?.kind !== 'bindings') throw new Error('narrow');
    for (const a of result.target.agents) {
      expect(typeof a.model.apiKeyRef).toBe('string');
      expect(a.model.apiKeyRef).toMatch(/^clawx:orch:/);
    }
  });

  it('缺失 model 时回报 MODEL_MISSING', () => {
    const canvas = buildCanvas('independent');
    // 把 sales 的 model 清空
    const broken: Canvas = {
      ...canvas,
      nodes: canvas.nodes.map((n) =>
        n.data.kind === 'agent' && n.data.agentId === 'sales'
          ? {
              ...n,
              data: { ...n.data, model: { ...n.data.model, model: '' } },
            }
          : n,
      ),
    };
    const result = compileCanvas(broken);
    expect(result.ok).toBe(false);
    expect(result.errors?.some((e) => e.code === 'MODEL_MISSING')).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe('compileCanvas · 👔 line', () => {
  it('编译为 spawn target，systemPromptPatch 列出全部 worker', () => {
    const canvas = buildCanvas('line');
    const result = compileCanvas(canvas);

    expect(result.ok).toBe(true);
    expect(result.target?.kind).toBe('spawn');
    if (result.target?.kind !== 'spawn') throw new Error('narrow');

    expect(result.target.orchestrator.id).toBe('coordinator');
    expect(result.target.workers.map((w) => w.id).sort()).toEqual([
      'worker_1',
      'worker_2',
      'worker_3',
    ]);
    expect(result.target.aggregator.strategy).toBe('summarize');

    const patch = result.target.systemPromptPatch;
    expect(patch).toContain('sessions_spawn');
    expect(patch).toContain('worker_1');
    expect(patch).toContain('worker_2');
    expect(patch).toContain('worker_3');

    // orchestrator 自己也应该带上同一份 patch
    expect(result.target.orchestrator.systemPromptPatch).toBe(patch);
    assertNoPlaintextSecrets(result.target);
  });

  it('line 模板缺失 worker（全部删掉）→ LINE_NO_WORKER', () => {
    const canvas = buildCanvas('line');
    const stripped: Canvas = {
      ...canvas,
      nodes: canvas.nodes.filter(
        (n) => !(n.data.kind === 'agent' && n.data.role === 'worker'),
      ),
      edges: canvas.edges.filter(
        (e) => !/^worker_/.test(e.source) && !/^worker_/.test(e.target),
      ),
    };
    const result = compileCanvas(stripped);
    expect(result.ok).toBe(false);
    expect(result.errors?.some((e) => e.code === 'LINE_NO_WORKER')).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe('compileCanvas · 🏭 pipeline', () => {
  it('按拓扑顺序生成 steps，首步读 trigger.message，后续读上步 output', () => {
    const canvas = buildCanvas('pipeline');
    const result = compileCanvas(canvas);

    expect(result.ok).toBe(true);
    expect(result.target?.kind).toBe('workflow');
    if (result.target?.kind !== 'workflow') throw new Error('narrow');

    expect(result.target.minLobsterVersion).toBe('0.4.0');
    expect(result.target.agents).toHaveLength(3);

    const steps = result.target.steps ?? [];
    expect(steps.map((s) => s.id)).toEqual(['dev', 'qa', 'ops']);
    expect(steps[0].input).toBe('{{trigger.message}}');
    expect(steps[1].input).toBe('{{steps.dev.output}}');
    expect(steps[2].input).toBe('{{steps.qa.output}}');

    // YAML 形状粗检。`0.4.0` 不含 YAML 特殊字符，yamlQuote 会裸输出。
    const yaml = result.target.yaml;
    expect(yaml).toContain('version: 0.4.0');
    expect(yaml).toContain('workflow:');
    expect(yaml).toContain('steps:');
    // 三个 step 的 id 都应出现在 YAML 里
    expect(yaml).toContain('id: dev');
    expect(yaml).toContain('id: qa');
    expect(yaml).toContain('id: ops');
    // output 引用最后一步
    expect(yaml).toContain("output: '{{steps.ops.output}}'");

    assertNoPlaintextSecrets(result.target);
  });

  it('Lobster 版本低于 0.4.0 时拒绝编译', () => {
    const canvas = buildCanvas('pipeline');
    const result = compileCanvas(canvas, { lobsterVersion: '0.3.9' });
    expect(result.ok).toBe(false);
    expect(
      result.errors?.some((e) => e.code === 'LOBSTER_VERSION_TOO_LOW'),
    ).toBe(true);
  });

  it('Lobster 版本等于 0.4.0 可通过', () => {
    const canvas = buildCanvas('pipeline');
    const result = compileCanvas(canvas, { lobsterVersion: '0.4.0' });
    expect(result.ok).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe('compileCanvas · 🔄 review-loop', () => {
  it('编译为 workflow-loop，保留 maxIterations / breakCondition / body', () => {
    const canvas = buildCanvas('review-loop');
    const result = compileCanvas(canvas);

    expect(result.ok).toBe(true);
    expect(result.target?.kind).toBe('workflow-loop');
    if (result.target?.kind !== 'workflow-loop') throw new Error('narrow');

    expect(result.target.minLobsterVersion).toBe('0.5.0');
    expect(result.target.agents.map((a) => a.id).sort()).toEqual([
      'producer',
      'reviewer',
    ]);

    const loop = result.target.loop;
    expect(loop).toBeDefined();
    expect(loop?.maxIterations).toBe(5);
    expect(loop?.breakCondition).toBe('reviewer.approved == true');
    expect(loop?.body.map((s) => s.agent)).toEqual(['producer', 'reviewer']);

    const yaml = result.target.yaml;
    expect(yaml).toContain('loop:');
    expect(yaml).toContain('max_iterations: 5');
    expect(yaml).toContain("break_condition: 'reviewer.approved == true'");
    expect(yaml).toContain('id: producer');
    expect(yaml).toContain('id: reviewer');
    // 最终 output 读最后一轮 producer 产出
    expect(yaml).toContain("{{loop.last.steps.producer.output}}");

    assertNoPlaintextSecrets(result.target);
  });

  it('review-loop 的 Lobster 版本门槛是 0.5.0', () => {
    const canvas = buildCanvas('review-loop');
    expect(compileCanvas(canvas, { lobsterVersion: '0.4.9' }).ok).toBe(false);
    expect(compileCanvas(canvas, { lobsterVersion: '0.5.0' }).ok).toBe(true);
    expect(compileCanvas(canvas, { lobsterVersion: '1.0.0' }).ok).toBe(true);
  });

  it('loop body 的 producer 输入：iter 0 读 trigger，其余读 reviewer 反馈', () => {
    const canvas = buildCanvas('review-loop');
    const result = compileCanvas(canvas);
    if (result.target?.kind !== 'workflow-loop') throw new Error('narrow');
    const producerStep = result.target.loop?.body.find(
      (s) => s.agent === 'producer',
    );
    expect(producerStep?.input).toContain('loop.iteration == 0');
    expect(producerStep?.input).toContain('trigger.message');
    expect(producerStep?.input).toContain('steps.reviewer.output.feedback');
  });
});

// ─────────────────────────────────────────────────────────────────────────
describe('compileCanvas · 通用性质', () => {
  it('所有模板都是纯函数：同一画布编译两次产物一致', () => {
    for (const { kind } of TEMPLATES) {
      const canvas = buildCanvas(kind);
      const a = compileCanvas(canvas);
      const b = compileCanvas(canvas);
      expect(a).toEqual(b);
    }
  });

  it('所有模板：hydrate 后均可 Dry Run 通过', () => {
    for (const { kind } of TEMPLATES) {
      const result = compileCanvas(buildCanvas(kind));
      expect({ kind, ok: result.ok, errs: result.errors ?? [] }).toEqual({
        kind,
        ok: true,
        errs: [],
      });
    }
  });
});

describe('cmpVersion', () => {
  it('按段语义比较', () => {
    expect(cmpVersion('0.4.0', '0.4.0')).toBe(0);
    expect(cmpVersion('0.4.1', '0.4.0')).toBe(1);
    expect(cmpVersion('0.3.9', '0.4.0')).toBe(-1);
    expect(cmpVersion('1.0', '0.99.99')).toBe(1);
    expect(cmpVersion('0.4', '0.4.0')).toBe(0);
  });
});
