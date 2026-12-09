/// <reference types="vite/client" />

declare const __STUDIO_RELEASE__: string;

interface ImportMetaEnv {
  readonly VITE_GLITCHTIP_DSN?: string;
  readonly VITE_GLITCHTIP_FULL_PAYLOADS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
