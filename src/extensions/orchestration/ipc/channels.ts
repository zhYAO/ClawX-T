/**
 * Orchestration IPC channel 常量。
 *
 * renderer 和 main 共用这一份名单，避免字符串手抖。
 * 这些名字要加进 electron/preload/index.ts 的 validChannels 白名单。
 */
export const ORCH_CHANNELS = {
  list: 'orchestration:list',
  create: 'orchestration:create',
  delete: 'orchestration:delete',
  loadCanvas: 'orchestration:loadCanvas',
  saveCanvas: 'orchestration:saveCanvas',

  // Secret（keychain / secure store）
  secretSet: 'orchestration:secret.set',
  secretGet: 'orchestration:secret.get',
  secretDelete: 'orchestration:secret.delete',
  secretFingerprint: 'orchestration:secret.fingerprint',

  // 编译 / 校验
  compile: 'orchestration:compile',
  validate: 'orchestration:validate',
  /** 写入由 renderer 编译出的产物到 <orchId>/compiled/ */
  writeCompiled: 'orchestration:writeCompiled',
  /** 读取 target.json（供调试 / 未来 runtime 使用） */
  readCompiledTarget: 'orchestration:readCompiledTarget',
} as const;

export type OrchChannel = (typeof ORCH_CHANNELS)[keyof typeof ORCH_CHANNELS];
