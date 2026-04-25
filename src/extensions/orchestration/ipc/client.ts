/**
 * Orchestration IPC 客户端（renderer 侧）
 *
 * 所有持久化与密钥操作走这里，不直接碰 window.electron.ipcRenderer，
 * 方便测试替换为 in-memory fake。
 */
import type { Canvas, CompileTarget, OrchestrationMeta, SecretRef } from '../types';
import { ORCH_CHANNELS } from './channels';

interface SecretSetPayload {
  scope: string;
  /** 明文。仅在这一次 IPC 调用里出现，永不入 store。 */
  value: string;
}

interface SecretSetResult {
  ok: true;
  /** 主进程生成的指纹，如 "***abc" */
  fingerprint: string;
  /** 回传 scope，方便渲染层存入 SecretRef */
  scope: string;
}

export interface OrchestrationIpc {
  list(): Promise<OrchestrationMeta[]>;
  create(input: { meta: OrchestrationMeta; canvas: Canvas }): Promise<void>;
  delete(id: string): Promise<void>;
  loadCanvas(id: string): Promise<Canvas>;
  saveCanvas(id: string, canvas: Canvas): Promise<void>;

  /** 返回指纹；明文永不回到 renderer */
  secretSet(payload: SecretSetPayload): Promise<SecretRef>;
  /** 获取指纹（明文不返回）；未设则返回 null */
  secretFingerprint(scope: string): Promise<string | null>;
  secretDelete(scope: string): Promise<void>;

  /** 写入编译产物到 compiled/，返回落盘文件路径列表（日志/调试用） */
  writeCompiled(id: string, target: CompileTarget): Promise<string[]>;
  /** 读回结构化 target.json；未编译返回 null */
  readCompiledTarget(id: string): Promise<CompileTarget | null>;
}

function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
  const ipc = (window as unknown as {
    electron: {
      ipcRenderer: { invoke: (c: string, ...a: unknown[]) => Promise<T> };
    };
  }).electron?.ipcRenderer;
  if (!ipc) {
    return Promise.reject(new Error('electron.ipcRenderer unavailable'));
  }
  return ipc.invoke(channel, ...args);
}

export const orchestrationIpc: OrchestrationIpc = {
  list: () => invoke<OrchestrationMeta[]>(ORCH_CHANNELS.list),

  create: (input) => invoke<void>(ORCH_CHANNELS.create, input),

  delete: (id) => invoke<void>(ORCH_CHANNELS.delete, id),

  loadCanvas: (id) => invoke<Canvas>(ORCH_CHANNELS.loadCanvas, id),

  saveCanvas: (id, canvas) => invoke<void>(ORCH_CHANNELS.saveCanvas, id, canvas),

  async secretSet(payload) {
    const result = await invoke<SecretSetResult>(ORCH_CHANNELS.secretSet, payload);
    return { scope: result.scope, fingerprint: result.fingerprint };
  },

  secretFingerprint: (scope) =>
    invoke<string | null>(ORCH_CHANNELS.secretFingerprint, scope),

  secretDelete: (scope) => invoke<void>(ORCH_CHANNELS.secretDelete, scope),

  writeCompiled: (id, target) =>
    invoke<string[]>(ORCH_CHANNELS.writeCompiled, id, target),

  readCompiledTarget: (id) =>
    invoke<CompileTarget | null>(ORCH_CHANNELS.readCompiledTarget, id),
};

/**
 * 构造 SecretRef 的 scope 字符串。
 * 格式: `clawx:orch:<orchId>:<agentId>:<purpose>`
 * 例:   `clawx:orch:research-team-a9f:coordinator:anthropic-apiKey`
 */
export function buildSecretScope(
  orchId: string,
  agentId: string,
  purpose: string,
): string {
  return `clawx:orch:${orchId}:${agentId}:${purpose}`;
}
