/**
 * 折叠式分组（PRD §6：默认只显示 Basic + Model，其余按需展开）
 */
import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

interface Props {
  title: string;
  defaultOpen?: boolean;
  badge?: ReactNode;
  children: ReactNode;
}

export function CollapsibleSection({ title, defaultOpen = false, badge, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="border-b last:border-b-0">
      <button
        type="button"
        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium transition hover:bg-muted/50"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="flex items-center gap-2">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
          )}
          {title}
        </span>
        {badge}
      </button>
      <div className={cn('overflow-hidden transition-all', open ? 'max-h-[2000px]' : 'max-h-0')}>
        <div className="space-y-3 px-4 pb-4">{children}</div>
      </div>
    </div>
  );
}
