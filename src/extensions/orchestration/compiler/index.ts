/**
 * Orchestration Compiler —— PRD §8.3
 *
 * 职责：Canvas DAG → CompileTarget（bindings / spawn / workflow / workflow-loop）
 *
 * 约束：
 *   - 纯函数。相同 Canvas 必须得到相同产物。
 *   - 不依赖 Electron / 不做 I/O。主进程和 renderer 共用。
 *   - 必须先通过 validate；编译层做防御式再校验（Trigger 数量 / Agent 必要字段）。
 */
import type { Canvas, CompileResult, ValidationError } from '../types';
import { validateCanvas } from '../validation';
import { compileIndependent } from './independent';
import { compileLine } from './line';
import { compilePipeline } from './pipeline';
import { compileReviewLoop } from './review-loop';

/**
 * 编译上下文 —— 主要是"环境性"信息（Lobster 版本、全局默认 provider 等）。
 * M3 先接 lobsterVersion，其他字段 M5 再补。
 */
export interface CompileContext {
  /** 当前系统安装的 Lobster 版本（来自 Settings），用于 workflow 模板版本校验。 */
  lobsterVersion?: string;
}

export function compileCanvas(
  canvas: Canvas,
  ctx: CompileContext = {},
): CompileResult {
  // 1) 语义校验（同 UI 侧 Validate 按钮）
  const errors: ValidationError[] = validateCanvas(canvas);

  // 2) Lobster 版本校验（仅 workflow 类模板需要）
  const versionErr = checkLobsterVersion(canvas, ctx);
  if (versionErr) errors.push(versionErr);

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  // 3) 分模板编译
  try {
    switch (canvas.template) {
      case 'independent':
        return { ok: true, target: compileIndependent(canvas) };
      case 'line':
        return { ok: true, target: compileLine(canvas) };
      case 'pipeline':
        return { ok: true, target: compilePipeline(canvas) };
      case 'review-loop':
        return { ok: true, target: compileReviewLoop(canvas) };
      default: {
        const exhaustive: never = canvas.template;
        throw new Error(`Unknown template: ${String(exhaustive)}`);
      }
    }
  } catch (err) {
    // 编译期错误（拓扑不合法、角色缺失等）收敛成 ValidationError
    return {
      ok: false,
      errors: [
        {
          nodeId: null,
          code: 'AGENT_ID_INVALID', // 占位：没有更合适的通用 code；M3 够用
          message: `Compiler error: ${(err as Error).message}`,
        },
      ],
    };
  }
}

/**
 * 把 "0.4.0" 这样的语义版本号比较为数字元组。松散解析：非数字段落视为 0。
 * 例：cmpVersion("0.4.1", "0.4.0") === 1
 */
export function cmpVersion(a: string, b: string): number {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da < db ? -1 : 1;
  }
  return 0;
}

function checkLobsterVersion(canvas: Canvas, ctx: CompileContext): ValidationError | null {
  if (canvas.template !== 'pipeline' && canvas.template !== 'review-loop') return null;
  // 期望的最低版本
  const required = canvas.template === 'pipeline' ? '0.4.0' : '0.5.0';
  // 未提供实际版本 —— M3 允许宽松通过；M5 Settings 接入后会强制提供
  if (!ctx.lobsterVersion) return null;
  if (cmpVersion(ctx.lobsterVersion, required) < 0) {
    return {
      nodeId: null,
      code: 'LOBSTER_VERSION_TOO_LOW',
      message: `模板 "${canvas.template}" 需要 Lobster ≥ ${required}（当前 ${ctx.lobsterVersion}）`,
    };
  }
  return null;
}
