/**
 * Orchestration 编辑器页（对应 PRD §10.2）
 *
 * 布局：顶部栏 + 画布 + 右侧节点编辑面板
 *  - PRD §5.1: 砍掉左栏，把切换编排/模板的下拉折到顶部
 *  - M4 实装"测试对话"浮动抽屉；"发布 ▾"（M5-M6）仍保留按钮坑
 */
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  MessageSquare,
  Save,
  Share2,
  AlertTriangle,
  UserPlus,
  UserMinus,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useOrchestrationStore } from '../store/orchestration-store';
import { useTestDialogStore } from '../store/test-dialog-store';
import { OrchestrationCanvas } from './canvas/OrchestrationCanvas';
import { NodeEditor } from './editor/NodeEditor';
import { TestDialogDrawer } from './test-dialog/TestDialogDrawer';
import { TEMPLATES } from '../templates';

export function CanvasEditor() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const canvas = useOrchestrationStore((s) => s.canvas);
  const orchId = useOrchestrationStore((s) => s.currentOrchId);
  const list = useOrchestrationStore((s) => s.list);
  const dirty = useOrchestrationStore((s) => s.dirty);
  const errors = useOrchestrationStore((s) => s.validationErrors);
  const selectedNodeId = useOrchestrationStore((s) => s.selectedNodeId);
  const openOrch = useOrchestrationStore((s) => s.openOrch);
  const closeOrch = useOrchestrationStore((s) => s.closeOrch);
  const fetchList = useOrchestrationStore((s) => s.fetchList);
  const dryRun = useOrchestrationStore((s) => s.dryRun);
  const save = useOrchestrationStore((s) => s.save);
  const addLineWorker = useOrchestrationStore((s) => s.addLineWorker);
  const removeLineWorker = useOrchestrationStore((s) => s.removeLineWorker);

  const setDialogOpen = useTestDialogStore((s) => s.setOpen);
  const dialogOpen = useTestDialogStore((s) => s.open);
  const dialogRunning = useTestDialogStore((s) => s.running);

  const [validated, setValidated] = useState<null | { ok: boolean; count: number }>(null);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void openOrch(id).catch((err) => {
      if (!cancelled) {
        toast.error(`加载失败：${err}`);
        navigate('/orchestration');
      }
    });
    return () => {
      cancelled = true;
      closeOrch();
    };
  }, [id, openOrch, closeOrch, navigate]);

  const currentMeta = list.find((o) => o.id === orchId);
  const tmpl = canvas ? TEMPLATES.find((t) => t.kind === canvas.template) : undefined;

  const handleValidate = () => {
    // Dry Run = validate + compile 全部通过
    const result = dryRun();
    const count = result.errors?.length ?? 0;
    setValidated({ ok: result.ok, count });
    if (result.ok && result.target) {
      toast.success(`Dry Run 通过（target=${result.target.kind}）`);
    } else {
      toast.error(`${count} 个问题，详见右侧面板 / 节点染色`);
    }
  };

  // ── 直线管理专属：增删 Worker
  const isLine = canvas?.template === 'line';
  const workerCount = canvas
    ? canvas.nodes.filter((n) => n.data.kind === 'agent' && n.data.role === 'worker').length
    : 0;
  const selectedNode = canvas?.nodes.find((n) => n.id === selectedNodeId);
  const canRemoveSelectedWorker =
    isLine &&
    selectedNode?.data.kind === 'agent' &&
    selectedNode.data.role === 'worker' &&
    workerCount > 1;

  const handleAddWorker = () => {
    const id = addLineWorker();
    if (id) {
      toast.success(`已新增 ${id}`);
    } else {
      toast.error('无法新增 Worker（非直线管理模板？）');
    }
  };

  const handleRemoveWorker = () => {
    if (!selectedNodeId) return;
    const removed = removeLineWorker(selectedNodeId);
    if (!removed) {
      toast.error(workerCount <= 1 ? '至少保留 1 个 Worker' : '仅可删除 Worker 节点');
    }
  };

  const handleSave = async () => {
    try {
      await save();
      setValidated({ ok: true, count: 0 });
      toast.success('已保存');
    } catch (err) {
      toast.error(`保存失败：${err}`);
    }
  };

  const goBack = () => navigate('/orchestration');

  return (
    <div className="flex h-full flex-col">
      {/* 顶部栏 */}
      <header className="flex items-center gap-3 border-b bg-background/60 px-4 py-2">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={goBack}>
          <ArrowLeft className="h-4 w-4" />
        </Button>

        <div className="flex items-center gap-2">
          <span className="text-xl">{tmpl?.emoji}</span>
          <div>
            <div className="text-sm font-semibold">
              {currentMeta?.name ?? orchId}
              {dirty && <span className="ml-2 text-xs text-amber-600">未保存</span>}
            </div>
            <div className="text-[10px] text-muted-foreground">
              {tmpl?.name.zh} · target={tmpl?.compileTarget}
            </div>
          </div>
        </div>

        {/* 顶部下拉占位：模板 / 已有编排 / 新建 — v1 只保留入口雏形 */}
        <div className="ml-4 flex items-center gap-1 text-xs text-muted-foreground">
          <Button variant="ghost" size="sm" className="h-7 gap-1" disabled>
            模板 <ChevronDown className="h-3 w-3" />
          </Button>
          <Button variant="ghost" size="sm" className="h-7 gap-1" onClick={goBack}>
            已有编排 <ChevronDown className="h-3 w-3" />
          </Button>
        </div>

        {isLine && (
          <div className="ml-2 flex items-center gap-1 rounded-md border border-dashed px-2 py-1">
            <span className="text-[10px] text-muted-foreground">
              Workers · {workerCount}
            </span>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-2"
              onClick={handleAddWorker}
              title="新增 Worker"
            >
              <UserPlus className="h-3.5 w-3.5" /> 新增
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-2"
              onClick={handleRemoveWorker}
              disabled={!canRemoveSelectedWorker}
              title={
                !selectedNodeId
                  ? '先选中一个 Worker 节点'
                  : !canRemoveSelectedWorker
                    ? workerCount <= 1
                      ? '至少保留 1 个 Worker'
                      : '仅可删除 Worker 节点'
                    : '删除选中 Worker'
              }
            >
              <UserMinus className="h-3.5 w-3.5" /> 删除
            </Button>
          </div>
        )}

        <div className="ml-auto flex items-center gap-2">
          {validated && (
            <div
              className={
                validated.ok
                  ? 'flex items-center gap-1 text-xs text-emerald-600'
                  : 'flex items-center gap-1 text-xs text-red-600'
              }
            >
              {validated.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
              {validated.ok ? '已校验' : `${validated.count} 个问题`}
            </div>
          )}
          <Button variant="outline" size="sm" onClick={handleValidate}>
            Validate
          </Button>
          <Button
            variant={dialogOpen ? 'secondary' : 'ghost'}
            size="sm"
            className="gap-1"
            onClick={() => setDialogOpen(!dialogOpen)}
            title={dialogRunning ? '测试对话运行中' : '打开/关闭测试对话'}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            测试对话{dialogRunning ? '…' : ''}
          </Button>
          <Button size="sm" className="gap-1" onClick={handleSave} disabled={!dirty}>
            <Save className="h-3.5 w-3.5" /> 保存
          </Button>
          <Button variant="outline" size="sm" className="gap-1" disabled title="M5-M6 开放">
            <Share2 className="h-3.5 w-3.5" /> 发布
          </Button>
        </div>
      </header>

      {/* 画布 + 右侧编辑面板 */}
      <div className="flex min-h-0 flex-1">
        <div className="relative min-w-0 flex-1">
          <OrchestrationCanvas />

          {/* M4：测试对话浮动抽屉（canvas 右下） */}
          <TestDialogDrawer />

          {/* 校验错误面板：底部横幅 */}
          {errors.length > 0 && (
            <div className="absolute bottom-4 right-4 max-h-[30vh] w-[360px] overflow-auto rounded-lg border bg-red-500/5 p-3 shadow-lg backdrop-blur">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                {errors.length} 个问题
              </div>
              <ul className="space-y-1 text-[11px] text-red-700/90 dark:text-red-300/90">
                {errors.map((e, i) => (
                  <li key={i}>
                    <span className="font-mono text-[10px] opacity-60">[{e.code}]</span>{' '}
                    {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <aside className="w-[380px] shrink-0 border-l bg-background/60">
          <NodeEditor />
        </aside>
      </div>
    </div>
  );
}

export default CanvasEditor;
