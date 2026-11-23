import type { Meta, StoryObj } from "@storybook/react-vite";
import { NodePrototypesPage } from "./NodePrototypesPage";

const meta: Meta<typeof NodePrototypesPage> = {
  title: "Canvas/Node Redesign Prototypes",
  component: NodePrototypesPage,
  parameters: {
    layout: "fullscreen",
  },
};

export default meta;
type Story = StoryObj<typeof NodePrototypesPage>;

export const Default: Story = {
  render: () => <NodePrototypesPage />,
};
