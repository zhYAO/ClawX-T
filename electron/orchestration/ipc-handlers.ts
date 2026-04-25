/**
 * Orchestration IPC handlers（主进程）
 *
 * 在 electron/main/ipc-handlers.ts 里调用 registerOrchestrationIpc(ipcMain) 一次。
 * 通道名与 src/extensions/orchestration/ipc/channels.ts 对齐。
 */
import type { IpcMain } from 'electron';
import {
  createOrchestration,
  deleteOrchestration,
  listOrchestrations,
  loadCanvas,
  saveCanvas,
  type OrchestrationMetaFile,
} from './storage';
import {
  secretDelete,
  secretFingerprint,
  secretSet,
  type SecretSetResult,
} from './secret-service';
import {
  readCompiledTarget,
  writeCompiled,
  type CompileTargetIn,
} from './compiled-storage';
import { logger } from '../utils/logger';

interface CreateInput {
  meta: OrchestrationMetaFile;
  canvas: unknown;
}

interface SecretSetPayload {
  scope: string;
  value: string;
}

export function registerOrchestrationIpc(ipcMain: IpcMain): void {
  ipcMain.handle('orchestration:list', async () => {
    return listOrchestrations();
  });

  ipcMain.handle('orchestration:create', async (_, input: CreateInput) => {
    await createOrchestration(input.meta, input.canvas);
  });

  ipcMain.handle('orchestration:delete', async (_, id: string) => {
    await deleteOrchestration(id);
  });

  ipcMain.handle('orchestration:loadCanvas', async (_, id: string) => {
    return loadCanvas(id);
  });

  ipcMain.handle('orchestration:saveCanvas', async (_, id: string, canvas: unknown) => {
    await saveCanvas(id, canvas);
  });

  // ─── Secret service ───
  // 注意：secretGet 故意不挂 IPC！renderer 永远拿不到明文。
  ipcMain.handle(
    'orchestration:secret.set',
    async (_, payload: SecretSetPayload): Promise<SecretSetResult> => {
      return secretSet(payload.scope, payload.value);
    },
  );

  ipcMain.handle(
    'orchestration:secret.fingerprint',
    async (_, scope: string): Promise<string | null> => {
      return secretFingerprint(scope);
    },
  );

  ipcMain.handle('orchestration:secret.delete', async (_, scope: string): Promise<void> => {
    await secretDelete(scope);
  });

  // ─── 编译产物 ───
  ipcMain.handle(
    'orchestration:writeCompiled',
    async (_, id: string, target: CompileTargetIn): Promise<string[]> => {
      return writeCompiled(id, target);
    },
  );

  ipcMain.handle(
    'orchestration:readCompiledTarget',
    async (_, id: string): Promise<CompileTargetIn | null> => {
      return readCompiledTarget(id);
    },
  );

  logger.info('[orchestration] IPC handlers registered');
}
