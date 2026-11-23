import type { Meta, StoryObj } from "@storybook/react-vite";
import { IdeaNodePlayground } from "./IdeaNodePlayground";

const meta: Meta<typeof IdeaNodePlayground> = {
  title: "Canvas/Playground - 1. Idea Node",
  component: IdeaNodePlayground,
  parameters: {
    layout: "fullscreen",
  },
};

export default meta;
type Story = StoryObj<typeof IdeaNodePlayground>;

export const Default: Story = {
  render: () => <IdeaNodePlayground />,
};
