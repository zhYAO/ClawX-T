/**
 * Orchestration 列表页（对应 PRD §10.1）
 *
 * 空态：展示 4 个模板卡片。
 * 非空态：顶部工具栏 + 列表 + 模板区。
 *
 * 注：ClawX 没有统一的 Dialog 组件，这里用轻量的内置模态（纯 tailwind）。
 *     ConfirmDialog 的 API 在 ClawX 中为 {message, onCancel, confirmLabel} 风格。
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Workflow, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useOrchestrationStore } from '../../store/orchestration-store';
import { TEMPLATES, type TemplateMeta } from '../../templates';
import type { TemplateKind } from '../../types';

export function OrchestrationList() {
  const navigate = useNavigate();
  const list = useOrchestrationStore((s) => s.list);
  const loading = useOrchestrationStore((s) => s.listLoading);
  const error = useOrchestrationStore((s) => s.listError);
  const fetchList = useOrchestrationStore((s) => s.fetchList);
  const createFromTemplate = useOrchestrationStore((s) => s.createFromTemplate);
  const deleteOrch = useOrchestrationStore((s) => s.deleteOrch);

  const [creating, setCreating] = useState<TemplateMeta | null>(null);
  const [pendingName, setPendingName] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  const handleCreate = async () => {
    if (!creating || !pendingName.trim()) return;
    try {
      const id = await createFromTemplate(creating.kind, pendingName.trim());
      setCreating(null);
      setPendingName('');
      navigate(`/orchestration/${id}`);
    } catch (err) {
      toast.error(`Failed to create: ${err}`);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await deleteOrch(deleteId);
      toast.success('Deleted');
    } catch (err) {
      toast.error(`Delete failed: ${err}`);
    } finally {
      setDeleteId(null);
    }
  };

  const startCreate = (t: TemplateMeta) => {
    setCreating(t);
    setPendingName(`${t.name.zh}-${Math.random().toString(36).slice(2, 5)}`);
  };

  return (
    <div className="flex h-full flex-col">
      {/* 顶部栏 */}
      <div className="flex items-center justify-between border-b bg-background/60 px-6 py-3">
        <div className="flex items-center gap-2">
          <Workflow className="h-5 w-5 text-muted-foreground" />
          <h1 className="text-lg font-semibold">Orchestration</h1>
          <span className="ml-2 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-700 dark:text-amber-400">
            v1 · 预设模板
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-auto px-6 py-6">
        {error && (
          <div className="mb-4 rounded-md bg-red-500/10 p-3 text-sm text-red-600">
            加载失败：{error}
          </div>
        )}

        {/* 已有编排列表 */}
        {list.length > 0 && (
          <section className="mb-10">
            <h2 className="mb-3 text-sm font-semibold text-muted-foreground">已有编排</h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {list.map((o) => {
                const tmpl = TEMPLATES.find((t) => t.kind === (o.template as TemplateKind));
                return (
                  <Card
                    key={o.id}
                    className="group cursor-pointer transition hover:border-primary/50"
                    onClick={() => navigate(`/orchestration/${o.id}`)}
                  >
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-2xl">{tmpl?.emoji ?? '🤖'}</span>
                          <div>
                            <CardTitle className="text-base">{o.name}</CardTitle>
                            <CardDescription className="text-xs">
                              {tmpl?.name.zh ?? o.template}
                            </CardDescription>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 opacity-0 group-hover:opacity-100"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDeleteId(o.id);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent className="pt-0 text-xs text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <span
                          className={
                            o.valid
                              ? 'inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500'
                              : 'inline-flex h-1.5 w-1.5 rounded-full bg-amber-500'
                          }
                        />
                        {o.valid ? '已校验' : '未通过 Validate'}
                        <span className="ml-auto">v{o.compiledVersion}</span>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </section>
        )}

        {/* 模板区 */}
        <section>
          <h2 className="mb-3 text-sm font-semibold text-muted-foreground">
            {list.length === 0 ? '从模板开始（v1 仅支持预设）' : '基于模板新建'}
          </h2>

          {list.length === 0 && (
            <div className="mb-6 rounded-lg border border-dashed bg-muted/30 p-8 text-center">
              <Workflow className="mx-auto mb-3 h-10 w-10 text-muted-foreground/60" />
              <p className="text-sm text-muted-foreground">
                还没有编排。选一个模板开始，15 分钟内就能完成第一次对话。
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
            {TEMPLATES.map((t) => (
              <Card
                key={t.kind}
                className="cursor-pointer transition hover:border-primary/50 hover:shadow-md"
                onClick={() => startCreate(t)}
                data-testid={`template-card-${t.kind}`}
              >
                <CardHeader className="pb-2">
                  <div className="text-3xl">{t.emoji}</div>
                  <CardTitle className="text-base">{t.name.zh}</CardTitle>
                  <CardDescription className="text-xs">{t.tagline.zh}</CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>{t.nodeCount} 节点</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-mono">
                      {t.compileTarget}
                    </span>
                  </div>
                  {t.minLobsterVersion && (
                    <div className="mt-1.5 text-[10px] text-amber-600 dark:text-amber-400">
                      需 Lobster ≥ {t.minLobsterVersion}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>

          <p className="mt-4 text-[11px] text-muted-foreground">
            自定义拓扑（增删节点 / 改连线）将在 v2 开放。
          </p>
        </section>
      </div>

      {/* 新建模态（轻量自制，ClawX 没有 shadcn Dialog） */}
      {creating && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 dark:bg-black/60"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCreating(null);
          }}
        >
          <div className="w-[420px] rounded-lg border bg-background p-5 shadow-xl">
            <div className="mb-3 flex items-start justify-between">
              <div>
                <h3 className="text-base font-semibold">
                  {creating.emoji} 新建 · {creating.name.zh}
                </h3>
                <p className="text-xs text-muted-foreground">{creating.tagline.zh}</p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6"
                onClick={() => setCreating(null)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>

            <div className="space-y-2 py-2">
              <Label htmlFor="orch-name">编排名称</Label>
              <Input
                id="orch-name"
                value={pendingName}
                onChange={(e) => setPendingName(e.target.value)}
                placeholder="research-team"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleCreate();
                }}
              />
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCreating(null)}>
                取消
              </Button>
              <Button
                disabled={!pendingName.trim() || loading}
                onClick={handleCreate}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                创建并编辑
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 删除确认 */}
      <ConfirmDialog
        open={deleteId !== null}
        title="删除编排"
        message="删除后无法恢复，已绑定的 Channel / Cron 会失效。"
        confirmLabel="删除"
        variant="destructive"
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}

export default OrchestrationList;
