/**
 * Orchestration extension entry
 *
 * 以 RendererExtension 身份注册到 ClawX 现有 `rendererExtensionRegistry`。
 * 无需新建 plugin 契约 — 复用现有基础设施（PRD §8.1 的 ClawXPlugin 概念
 * 等价于此 RendererExtension）。
 */
import { Workflow } from 'lucide-react';
import type { RendererExtension } from '../types';
import { OrchestrationList } from './components/empty/OrchestrationList';
import { CanvasEditor } from './components/CanvasEditor';

export const orchestrationExtension: RendererExtension = {
  id: 'clawx-orchestration',
  sidebar: {
    id: 'clawx-orchestration',
    navItems: [
      {
        to: '/orchestration',
        icon: Workflow,
        label: 'Orchestration',
        labelI18nKey: 'sidebar.orchestration',
        testId: 'sidebar-nav-orchestration',
      },
    ],
  },
  routes: {
    id: 'clawx-orchestration',
    routes: [
      { path: '/orchestration', component: OrchestrationList },
      { path: '/orchestration/:id', component: CanvasEditor },
    ],
  },
  i18nResources: {
    en: { translation: { sidebar: { orchestration: 'Orchestration' } } },
    zh: { translation: { sidebar: { orchestration: '编排' } } },
    'zh-CN': { translation: { sidebar: { orchestration: '编排' } } },
  },
};
