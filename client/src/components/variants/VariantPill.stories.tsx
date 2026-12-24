import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { StepTitle, VariantPill, type PillVariant } from './VariantPill';

const meta = {
  title: 'Navigation/Variant switcher',
  component: VariantPill,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof VariantPill>;
export default meta;

const stories: PillVariant[] = [
  { id: 'pier', name: 'At the pier', line: 'A ferry leaves with one passenger missing.', warning: 'Idea changed' },
  { id: 'home', name: 'The long way home', line: 'Mara walks the coast to find her brother.' },
  { id: 'last', name: 'The night ferry leaves without anyone who was meant to be on board that evening' },
];

function Example({ small = false }: { small?: boolean }) {
  const [variants, setVariants] = useState(stories);
  const [currentId, setCurrentId] = useState('home');
  const add = async (source?: PillVariant) => {
    const id = crypto.randomUUID();
    setVariants([...variants, { ...source, id, name: source ? `${source.name} copy` : `Story ${variants.length + 1}` }]);
    setCurrentId(id);
  };
  const pill = (
    <VariantPill
      kind="story"
      small={small}
      variants={variants}
      currentId={currentId}
      onPick={setCurrentId}
      onCreate={() => add()}
      onDuplicate={(id) => add(variants.find((variant) => variant.id === id))}
      onRename={async (id, name) => setVariants(variants.map((variant) => variant.id === id ? { ...variant, name } : variant))}
      onPreviewDelete={async () => ({ text: 'This story will be removed.' })}
      onDelete={async (id) => {
        const remaining = variants.filter((variant) => variant.id !== id);
        setVariants(remaining);
        if (currentId === id) setCurrentId(remaining[0]?.id);
      }}
    />
  );
  return small ? pill : <StepTitle pill={variants.length > 0 && pill}>Story</StepTitle>;
}

export const Path: StoryObj = { render: () => <Example /> };
export const Small: StoryObj = { render: () => <Example small /> };
