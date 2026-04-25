/**
 * TestDialogDrawer — 画布右下角浮动测试对话抽屉
 *
 * PRD §7.2 要点：
 *   - 浮动按钮展开成迷你 Chat，不抢画布焦点（所以走右下浮层，非全屏 Sheet）
 *   - 输入首条消息 → 画布节点实时染色（由 test-dialog-store 驱动）
 *   - 失败节点红色高亮
 *   - "重置会话"一键清零
 *
 * 交互细节：
 *   - 默认折叠成圆形按钮；点击展开成 400×480 浮层（desktop）
 *   - 输入区 Enter 发送；Shift+Enter 换行
 *   - 运行中禁用输入，并显示 "Abort" 按钮
 */
import { useEffect, useRef } from 'react';
import {
  MessageSquare,
  X,
  Send,
  Square,
  RotateCcw,
  ChevronDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useOrchestrationStore } from '../../store/orchestration-store';
import {
  useTestDialogStore,
  type TestDialogMessage,
} from '../../store/test-dialog-store';

function MessageBubble({ msg }: { msg: TestDialogMessage }) {
  if (msg.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground">
          {msg.content}
        </div>
      </div>
    );
  }
  if (msg.role === 'system') {
    return (
      <div className="flex justify-center">
        <div className="max-w-[90%] rounded-md border border-dashed border-red-500/30 bg-red-500/5 px-2 py-1 text-[11px] text-red-700 dark:text-red-300">
          {msg.content}
        </div>
      </div>
    );
  }
  // assistant
  const perNode = msg.perNodeOutput ?? {};
  const entries = Object.entries(perNode);
  return (
    <div className="flex justify-start">
      <div className="max-w-[90%] rounded-lg border bg-muted/40 px-3 py-2">
        <div className="whitespace-pre-wrap text-sm">{msg.content}</div>
        {entries.length > 0 && (
          <details className="mt-2 border-t pt-1.5">
            <summary className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground">
              展开推理过程（{entries.length} 个 agent 贡献）
            </summary>
            <ul className="mt-1 space-y-1 text-[11px]">
              {entries.map(([nodeId, out]) => (
                <li key={nodeId} className="flex gap-1.5">
                  <span className="shrink-0 font-mono text-muted-foreground">
                    {nodeId}:
                  </span>
                  <span className="min-w-0 break-words">{out}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </div>
  );
}

export function TestDialogDrawer() {
  const canvas = useOrchestrationStore((s) => s.canvas);
  const compileContext = useOrchestrationStore((s) => s.compileContext);

  const open = useTestDialogStore((s) => s.open);
  const setOpen = useTestDialogStore((s) => s.setOpen);
  const toggleOpen = useTestDialogStore((s) => s.toggleOpen);
  const messages = useTestDialogStore((s) => s.messages);
  const input = useTestDialogStore((s) => s.input);
  const setInput = useTestDialogStore((s) => s.setInput);
  const running = useTestDialogStore((s) => s.running);
  const send = useTestDialogStore((s) => s.send);
  const abort = useTestDialogStore((s) => s.abort);
  const reset = useTestDialogStore((s) => s.reset);

  const scrollRef = useRef<HTMLDivElement>(null);

  // 自动滚底：每次 messages / running 变化都滑到最新
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, running, open]);

  const handleSend = () => {
    if (!canvas) return;
    if (!input.trim()) return;
    if (running) return;
    void send(canvas, compileContext, input);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSend();
    }
  };

  // 折叠：只显示右下浮动按钮
  if (!open) {
    return (
      <Button
        size="sm"
        className="absolute bottom-5 right-5 z-10 gap-1.5 shadow-lg"
        onClick={() => setOpen(true)}
        title="测试对话"
      >
        <MessageSquare className="h-3.5 w-3.5" /> 测试对话
      </Button>
    );
  }

  return (
    <div
      className={cn(
        'absolute bottom-5 right-5 z-10 flex w-[400px] flex-col overflow-hidden',
        'rounded-xl border bg-background shadow-2xl backdrop-blur',
        'max-h-[min(540px,calc(100%-3rem))]',
      )}
      role="dialog"
      aria-label="测试对话"
    >
      {/* 头 */}
      <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2">
        <MessageSquare className="h-3.5 w-3.5 text-primary" />
        <div className="text-xs font-semibold">测试对话</div>
        {running && (
          <div className="flex items-center gap-1 text-[10px] text-amber-600">
            <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
            运行中…
          </div>
        )}
        <div className="ml-auto flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={reset}
            disabled={running || messages.length === 0}
            title="重置会话"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={() => toggleOpen()}
            title="折叠"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6"
            onClick={() => setOpen(false)}
            title="关闭"
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* 消息列表 */}
      <div
        ref={scrollRef}
        className="flex-1 space-y-2 overflow-y-auto px-3 py-3"
      >
        {messages.length === 0 && (
          <div className="flex h-full items-center justify-center px-6 text-center text-[11px] text-muted-foreground">
            先在画布上配置好节点并 Validate 通过，再从这里发起测试对话。
            画布节点会按运行态染色：
            <span className="mx-1 inline-block h-2 w-2 rounded-full bg-slate-400" />
            idle ·
            <span className="mx-1 inline-block h-2 w-2 rounded-full bg-blue-500" />
            running ·
            <span className="mx-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />
            done ·
            <span className="mx-1 inline-block h-2 w-2 rounded-full bg-red-500" />
            failed
          </div>
        )}
        {messages.map((m) => (
          <MessageBubble key={m.id} msg={m} />
        ))}
      </div>

      {/* 输入区 */}
      <div className="flex items-end gap-1.5 border-t bg-background p-2">
        <textarea
          className={cn(
            'flex-1 resize-none rounded-md border bg-background px-2 py-1.5 text-sm',
            'focus:outline-none focus:ring-1 focus:ring-primary',
            'disabled:opacity-60',
          )}
          rows={2}
          placeholder={running ? '运行中…' : '输入要测试的消息（Enter 发送）'}
          value={input}
          disabled={running}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {running ? (
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={abort}
            title="中止"
          >
            <Square className="h-3.5 w-3.5" />
          </Button>
        ) : (
          <Button
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={handleSend}
            disabled={!input.trim() || !canvas}
            title="发送"
          >
            <Send className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    </div>
  );
}

export default TestDialogDrawer;
