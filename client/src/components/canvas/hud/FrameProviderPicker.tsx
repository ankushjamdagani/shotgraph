import type { ReactNode } from 'react';
import type { StoryboardFrameStyle } from '../../../../../server/src/domain/storyboard';
import {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from '../../ui/dropdown-menu';
import { StoryboardGenerationSettings } from './StoryboardGenerationSettings';

export const FRAME_STYLE_OPTIONS: Array<{ id: StoryboardFrameStyle; label: string }> = [
  { id: 'storyboard_sketch', label: 'Storyboard sketch' },
  { id: 'cinematic_frame', label: 'Cinematic frame' },
];

export interface FrameModelChoice {
  id: string;
  label: string;
  providerId: string;
  workflowId?: string;
  modelId?: string;
  disabled: boolean;
}

export interface FrameProviderPickerProps {
  action: string;
  actionButton: ReactNode;
  option?: FrameModelChoice;
  loading: boolean;
  options: FrameModelChoice[];
  onChange: (modelId: string) => void;
  style: StoryboardFrameStyle;
  onStyleChange: (style: StoryboardFrameStyle) => void;
  hasComposition?: boolean;
  styleLabel?: string;
}

export function FrameProviderPicker({
  action,
  actionButton,
  option,
  loading,
  options,
  onChange,
  style,
  onStyleChange,
  hasComposition = false,
  styleLabel = 'Frame style',
}: FrameProviderPickerProps) {
  return (
    <StoryboardGenerationSettings
      action={action}
      actionButton={actionButton}
      selected={option?.label ?? 'No model selected'}
      value={option?.id ?? ''}
      options={options}
      onChange={onChange}
    >
      {!option && (
        <DropdownMenuItem disabled>
          {loading ? 'Loading image models…' : 'Enable an image model in Settings'}
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      {hasComposition ? (
        <DropdownMenuItem disabled>
          Drawn in the film&apos;s look over the approved previs
        </DropdownMenuItem>
      ) : (
        <DropdownMenuRadioGroup
          aria-label={styleLabel}
          value={style}
          onValueChange={(nextStyle) => onStyleChange(nextStyle as StoryboardFrameStyle)}
        >
          <div className="px-3 py-1 text-xs font-medium text-text-muted">{styleLabel}</div>
          {FRAME_STYLE_OPTIONS.map(({ id, label }) => (
            <DropdownMenuRadioItem key={id} value={id}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      )}
    </StoryboardGenerationSettings>
  );
}
