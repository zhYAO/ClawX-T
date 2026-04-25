/**
 * Orchestration 路径解析（主进程）
 *
 * 数据根目录解析优先级：
 *   1. 显式环境变量 CLAWX_ORCH_DIR（绝对路径或 ~ 前缀）
 *      —— 测试/开发/沙箱时强烈建议用这个，避免污染本地 ~/.openclaw
 *   2. NODE_ENV=development 时自动落到 ~/.openclaw-dev/orchestrations/
 *      —— 开箱即用的 dev/prod 隔离，不需要显式设置环境变量
 *   3. 生产（默认）：~/.openclaw/orchestrations/
 *
 * 日志：启动时打印实际根目录一次，方便排查"为什么列表是空的"。
 */
import { join } from 'path';
import { homedir } from 'os';
import { getOpenClawConfigDir } from '../utils/paths';
import { logger } from '../utils/logger';

function expandTilde(p: string): string {
  return p.startsWith('~') ? p.replace('~', homedir()) : p;
}

let _loggedRoot = false;

export function getOrchestrationRoot(): string {
  const override = process.env.CLAWX_ORCH_DIR?.trim();
  let root: string;
  let source: string;

  if (override) {
    root = expandTilde(override);
    source = 'env:CLAWX_ORCH_DIR';
  } else if (process.env.NODE_ENV === 'development') {
    root = join(homedir(), '.openclaw-dev', 'orchestrations');
    source = 'dev default (~/.openclaw-dev)';
  } else {
    root = join(getOpenClawConfigDir(), 'orchestrations');
    source = 'prod default (~/.openclaw)';
  }

  if (!_loggedRoot) {
    _loggedRoot = true;
    logger.info(`[orchestration] data root = ${root} (${source})`);
  }
  return root;
}
