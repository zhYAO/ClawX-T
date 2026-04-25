/**
 * SecretInput — 密钥输入控件
 *
 * 约束（PRD §8.5）：
 *  - 明文**永不**留在组件 state；输入完立刻走 IPC 存入主进程
 *  - UI 仅展示指纹（主进程写入时返回）
 *  - focus 时不显示原文（现实做不到，因为原文不在 renderer），只显示"点击替换"
 */
import { useState } from 'react';
import { Eye, EyeOff, KeyRound, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { orchestrationIpc } from '../../ipc/client';
import type { SecretRef } from '../../types';

interface Props {
  scope: string;
  value?: SecretRef;
  onChange(ref: SecretRef | undefined): void;
  placeholder?: string;
  disabled?: boolean;
}

export function SecretInput({ scope, value, onChange, placeholder, disabled }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const ref = await orchestrationIpc.secretSet({ scope, value: draft });
      onChange(ref);
      setDraft('');
      setEditing(false);
      toast.success(`Secret saved (${ref.fingerprint})`);
    } catch (err) {
      toast.error(`Save failed: ${err}`);
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    try {
      await orchestrationIpc.secretDelete(scope);
      onChange(undefined);
      toast.success('Secret removed');
    } catch (err) {
      toast.error(`Remove failed: ${err}`);
    }
  };

  // 已有指纹 & 未进入编辑态：展示 fingerprint + 替换/清除
  if (value && !editing) {
    return (
      <div className="flex items-center gap-2">
        <div className="flex h-9 flex-1 items-center gap-2 rounded-md border bg-muted/40 px-3 text-xs">
          <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
          <span className="font-mono">{value.fingerprint}</span>
          <span className="text-muted-foreground/70">· 已存入 Keychain</span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          onClick={() => setEditing(true)}
        >
          替换
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          disabled={disabled}
          onClick={handleClear}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
    );
  }

  // 编辑态 or 从未设置
  return (
    <div className="flex items-center gap-2">
      <div className="relative flex-1">
        <Input
          type={visible ? 'text' : 'password'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={placeholder ?? 'sk-...'}
          disabled={disabled || saving}
          autoComplete="off"
          spellCheck={false}
          className="pr-9"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="absolute right-1 top-1 h-7 w-7"
          onClick={() => setVisible((v) => !v)}
          tabIndex={-1}
        >
          {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </Button>
      </div>
      <Button
        type="button"
        size="sm"
        disabled={!draft || saving || disabled}
        onClick={handleSave}
      >
        {saving ? '保存中…' : '保存'}
      </Button>
      {editing && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setEditing(false);
            setDraft('');
          }}
        >
          取消
        </Button>
      )}
    </div>
  );
}
