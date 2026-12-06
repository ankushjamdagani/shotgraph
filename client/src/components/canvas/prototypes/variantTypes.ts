import type { ComponentType } from 'react';

export interface PrototypeVariant {
  id: string;
  name: string;
  /** One-line design hypothesis the variant tests. */
  idea: string;
  Card: ComponentType;
  Panel: ComponentType;
}
