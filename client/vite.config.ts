import { execFileSync } from 'node:child_process';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function resolveStudioRelease(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim() || 'dev';
  } catch {
    return 'dev';
  }
}

const studioRelease = resolveStudioRelease();
const glitchtipAuthToken = process.env.GLITCHTIP_AUTH_TOKEN?.trim();
const glitchtipUrl = process.env.GLITCHTIP_URL?.trim();
const glitchtipOrg = process.env.GLITCHTIP_ORG?.trim();
const glitchtipProject = process.env.GLITCHTIP_PROJECT?.trim();

const plugins = [
  react(),
  ...(glitchtipAuthToken && glitchtipUrl && glitchtipOrg && glitchtipProject
    ? [
        sentryVitePlugin({
          url: glitchtipUrl,
          authToken: glitchtipAuthToken,
          org: glitchtipOrg,
          project: glitchtipProject,
          release: { name: studioRelease },
          sourcemaps: { delete: true },
          telemetry: false,
        }),
      ]
    : []),
];

export default defineConfig({
  plugins,
  define: {
    __STUDIO_RELEASE__: JSON.stringify(studioRelease),
  },
  server: {
    host: '127.0.0.1',
    port: Number(process.env.STUDIO_CLIENT_PORT || 3000),
    proxy: {
      '/api': process.env.STUDIO_API_URL || 'http://127.0.0.1:3030',
      '/media': process.env.STUDIO_API_URL || 'http://127.0.0.1:3030',
      '/ws': {
        target: (process.env.STUDIO_API_URL || 'http://127.0.0.1:3030').replace('http', 'ws'),
        ws: true,
      },
    },
  },
  build: {
    sourcemap: 'hidden',
    rollupOptions: {
      output: {
        manualChunks: {
          vendor_three: ['three'],
          vendor_xyflow: ['@xyflow/react'],
          vendor_lucide: ['lucide-react'],
        },
      },
    },
  },
});
