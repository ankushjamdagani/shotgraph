import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from './cn';

export interface CopyCardButtonProps {
  text: string;
  label?: string;
  className?: string;
}

export const CopyCardButton: React.FC<CopyCardButtonProps> = ({
  text,
  label = 'Copy card content',
  className,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!text.trim()) return;
    void navigator.clipboard?.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <button
      type="button"
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
      onClick={handleCopy}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          handleCopy(e);
        }
      }}
      className={cn(
        'z-20 flex size-7 items-center justify-center rounded-md border border-subtle bg-surface/90 text-text-muted shadow-xs backdrop-blur-sm transition-all duration-150',
        'hover:border-text-muted/70 hover:text-text-primary focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus',
        copied ? 'opacity-100 text-emerald-400 border-emerald-500/40' : 'opacity-0',
        className,
      )}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </button>
  );
};
