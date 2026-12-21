import React from 'react';
import { AlertCircle, AlertTriangle, Info } from 'lucide-react';

export type WorkspaceNoticeTone = 'info' | 'warning' | 'danger';

interface WorkspaceNoticeProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  tone?: WorkspaceNoticeTone;
  badge?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}

const TONE_CLASSES: Record<WorkspaceNoticeTone, string> = {
  info: 'border-subtle bg-card/85 text-text-primary',
  warning: 'border-amber-500/35 bg-amber-950/35 text-amber-100',
  danger: 'border-danger/40 bg-danger/10 text-danger',
};

const BADGE_CLASSES: Record<WorkspaceNoticeTone, string> = {
  info: 'border-subtle bg-surface text-text-secondary',
  warning: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
  danger: 'border-danger/40 bg-danger/15 text-danger',
};

export const WorkspaceNotice: React.FC<WorkspaceNoticeProps> = ({
  tone = 'info',
  badge,
  title,
  description,
  actions,
  role = 'status',
  className = '',
  ...rest
}) => {
  const Icon =
    tone === 'danger' ? AlertCircle : tone === 'warning' ? AlertTriangle : Info;

  return (
    <div
      role={role}
      className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${TONE_CLASSES[tone]} ${className}`}
      {...rest}
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {badge ? (
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${BADGE_CLASSES[tone]}`}
          >
            <Icon className="size-3 shrink-0" aria-hidden="true" />
            <span>{badge}</span>
          </span>
        ) : (
          <Icon className="size-3.5 shrink-0 opacity-80" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <span className="font-medium">{title}</span>
          {description && (
            <span className="ml-1.5 text-text-muted">{description}</span>
          )}
        </div>
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
      )}
    </div>
  );
};
