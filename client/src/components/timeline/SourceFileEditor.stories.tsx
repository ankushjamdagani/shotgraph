import type { Meta, StoryObj } from '@storybook/react-vite';
import { SourceFileEditor } from './SourceFileEditor';
const meta = { title: 'Editor/Source file', component: SourceFileEditor,
  args: { value: '', loading: false, error: '', disabled: false, dirty: false, onChange: () => {}, onRetry: () => {}, onSave: () => {} },
  decorators: [Story => <div className="w-96 bg-card p-4 text-text-primary"><Story /></div>],
} satisfies Meta<typeof SourceFileEditor>;
export default meta;
type Story = StoryObj<typeof meta>;
export const LoadingPaper: Story = { args: { loading: true }, globals: { theme: 'light' } };
export const LoadingFilmLab: Story = { ...LoadingPaper, globals: { theme: 'dark' } };
export const FailedPaper: Story = { args: { error: 'The source file is unavailable. Restore it and retry loading.' }, globals: { theme: 'light' } };
export const FailedFilmLab: Story = { ...FailedPaper, globals: { theme: 'dark' } };
export const EditedPaper: Story = { args: { value: '<html>Edited source</html>', dirty: true }, globals: { theme: 'light' } };
export const EditedFilmLab: Story = { ...EditedPaper, globals: { theme: 'dark' } };
