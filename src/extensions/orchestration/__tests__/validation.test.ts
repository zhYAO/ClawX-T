/**
 * Validation 单测：覆盖 PRD §8.3 所列的硬性校验规则。
 */
import { describe, it, expect } from 'vitest';
import { isValidAgentId, validateCanvas } from '../validation';
import { TEMPLATES, getTemplate } from '../templates';
import type { AgentNodeData, Canvas } from '../types';

describe('isValidAgentId', () => {
  it.each([
    ['abc', true],
    ['a_1-2', true],
    ['0start', true],
    ['ABC', false], // 大写
    ['_start', false], // 下划线开头
    ['-dash', false], // dash 开头
    ['a'.repeat(65), false], // 太长
    ['a.b', false], // 包含点
    ['', false],
  ])('validates "%s" as %s', (input, expected) => {
    expect(isValidAgentId(input)).toBe(expected);
  });
});

describe('validateCanvas (all templates)', () => {
  for (const tmpl of TEMPLATES) {
    it(`template "${tmpl.kind}" initially fails (missing model + key)`, () => {
      const canvas = tmpl.factory(`test-${tmpl.kind}`);
      const errors = validateCanvas(canvas);
      // 模板 factory 留空 model + apiKeyRef，必定报错
      expect(errors.length).toBeGreaterThan(0);
      // 至少覆盖 MODEL_MISSING 和 API_KEY_MISSING
      const codes = new Set(errors.map((e) => e.code));
      expect(codes.has('MODEL_MISSING')).toBe(true);
      expect(codes.has('API_KEY_MISSING')).toBe(true);
    });
  }
});

describe('validateCanvas edge cases', () => {
  function baseCanvas(): Canvas {
    const tmpl = getTemplate('independent');
    if (!tmpl) throw new Error('template not found');
    return tmpl.factory('orch-x');
  }

  function fillAgent(data: AgentNodeData): AgentNodeData {
    return {
      ...data,
      model: {
        ...data.model,
        model: 'claude-sonnet-4-6',
        apiKeyRef: { scope: `clawx:orch:orch-x:${data.agentId}:anthropic-apiKey`, fingerprint: '***abc' },
      },
    };
  }

  it('passes when all agents have model + key + trigger ok', () => {
    const canvas = baseCanvas();
    canvas.nodes = canvas.nodes.map((n) =>
      n.data.kind === 'agent' ? { ...n, data: fillAgent(n.data) } : n,
    );
    expect(validateCanvas(canvas)).toEqual([]);
  });

  it('catches AGENT_ID_DUPLICATE', () => {
    const canvas = baseCanvas();
    canvas.nodes = canvas.nodes.map((n) =>
      n.data.kind === 'agent' ? { ...n, data: fillAgent({ ...n.data, agentId: 'same' }) } : n,
    );
    const codes = validateCanvas(canvas).map((e) => e.code);
    expect(codes).toContain('AGENT_ID_DUPLICATE');
  });

  it('catches TRIGGER_MISSING', () => {
    const canvas = baseCanvas();
    canvas.nodes = canvas.nodes
      .filter((n) => n.type !== 'trigger')
      .map((n) => (n.data.kind === 'agent' ? { ...n, data: fillAgent(n.data) } : n));
    canvas.edges = canvas.edges.filter((e) => e.source !== 'trigger');
    const codes = validateCanvas(canvas).map((e) => e.code);
    expect(codes).toContain('TRIGGER_MISSING');
  });

  it('line template: LINE_NO_WORKER when all workers removed', () => {
    const tmpl = getTemplate('line');
    if (!tmpl) throw new Error('template not found');
    const canvas = tmpl.factory('orch-line');
    // 移除所有 worker
    canvas.nodes = canvas.nodes.filter(
      (n) => !(n.data.kind === 'agent' && n.data.role === 'worker'),
    );
    canvas.nodes = canvas.nodes.map((n) =>
      n.data.kind === 'agent' ? { ...n, data: fillAgent(n.data) } : n,
    );
    const codes = validateCanvas(canvas).map((e) => e.code);
    expect(codes).toContain('LINE_NO_WORKER');
  });

  it('line template: passes with just 1 worker', () => {
    const tmpl = getTemplate('line');
    if (!tmpl) throw new Error('template not found');
    const canvas = tmpl.factory('orch-line');
    // 删到只剩一个 worker
    const workers = canvas.nodes.filter(
      (n) => n.data.kind === 'agent' && n.data.role === 'worker',
    );
    const keep = workers[0].id;
    canvas.nodes = canvas.nodes.filter((n) => {
      if (n.data.kind !== 'agent' || n.data.role !== 'worker') return true;
      return n.id === keep;
    });
    canvas.nodes = canvas.nodes.map((n) =>
      n.data.kind === 'agent' ? { ...n, data: fillAgent(n.data) } : n,
    );
    const codes = validateCanvas(canvas).map((e) => e.code);
    expect(codes).not.toContain('LINE_NO_WORKER');
  });

  it('catches AGENT_ID_INVALID', () => {
    const canvas = baseCanvas();
    canvas.nodes = canvas.nodes.map((n, i) =>
      n.data.kind === 'agent'
        ? { ...n, data: fillAgent({ ...n.data, agentId: i === 1 ? 'INVALID!' : n.data.agentId }) }
        : n,
    );
    const codes = validateCanvas(canvas).map((e) => e.code);
    expect(codes).toContain('AGENT_ID_INVALID');
  });
});
