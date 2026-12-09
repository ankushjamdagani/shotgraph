/// <reference types="vite/client" />

declare const __STUDIO_RELEASE__: string;

interface ImportMetaEnv {
  readonly VITE_GLITCHTIP_DSN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
