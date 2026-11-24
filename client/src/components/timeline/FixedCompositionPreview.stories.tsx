import { useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { FixedCompositionPreview } from './FixedCompositionPreview';
import { Button } from '../ui/button';
const source = 'data:text/html,' + encodeURIComponent('<html><body style="margin:0;background:#222;color:white;font:48px sans-serif"><div style="position:absolute;left:60px;top:100px">Fixed 720 × 1280<br>composition pixels</div></body></html>');
function Example() {
  const frame = useRef<HTMLIFrameElement>(null);
  const [wide, setWide] = useState(false);
  return <section className="space-y-4"><Button onClick={() => setWide(value => !value)}>Resize preview dock</Button>
    <div className="relative bg-black" style={{ width: wide ? 360 : 240, height: 480 }}><FixedCompositionPreview frame={frame} src={source} width={720} height={1280} /></div>
  </section>;
}
const meta = { title: 'Editor/Fixed composition preview', component: Example } satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Light: Story = { globals: { theme: 'light' } };
export const Dark: Story = { globals: { theme: 'dark' } };
