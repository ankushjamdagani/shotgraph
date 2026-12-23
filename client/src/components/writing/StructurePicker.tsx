import { STORY_STRUCTURE_LABELS, type StoryStructure } from '../../../../server/src/domain/story';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { EDITABLE_WORD } from './BriefSentence';
import { sparkline, STORY_SHAPES } from './storyShape';

export function StructurePicker({ value, onChange }: { value: StoryStructure; onChange: (next: StoryStructure) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`Structure: ${STORY_SHAPES[value].told}`} className={`${EDITABLE_WORD} text-text-primary`}>
          {STORY_SHAPES[value].told}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as StoryStructure)}>
          {(Object.keys(STORY_STRUCTURE_LABELS) as StoryStructure[]).map((key) => (
            <DropdownMenuRadioItem key={key} value={key} className="justify-between text-text-muted focus:text-text-primary data-[state=checked]:text-text-primary">
              {STORY_SHAPES[key].told.replace(/^an? /, '')}
              <svg aria-hidden="true" viewBox="0 0 60 20" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ width: 60, height: 20 }}
                className="story-curve-edge">
                <path d={sparkline(STORY_SHAPES[key])} strokeLinejoin="round" />
              </svg>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
