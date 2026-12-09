import { execFileSync } from 'node:child_process';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

function resolveStudioRelease(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim() || 'dev';
  } catch {
    return 'dev';
  }
}

const studioRelease = resolveStudioRelease();

/**
 * Source map upload runs only on `vite build` when all GLITCHTIP_* settings are present. They are read from
 * the shell or from client/.env.local; Vite exposes only VITE_* variables to the bundle, so the token stays out.
 */
function glitchtipPlugin(mode: string) {
  const env = loadEnv(mode, process.cwd(), 'GLITCHTIP_');
  const authToken = env.GLITCHTIP_AUTH_TOKEN?.trim();
  const url = env.GLITCHTIP_URL?.trim();
  const org = env.GLITCHTIP_ORG?.trim();
  const project = env.GLITCHTIP_PROJECT?.trim();
  if (!authToken || !url || !org || !project) return [];
  return [
    sentryVitePlugin({
      url,
      authToken,
      org,
      project,
      release: { name: studioRelease },
      sourcemaps: { delete: true },
      telemetry: false,
    }),
  ];
}

export default defineConfig(({ command, mode }) => ({
  plugins: [react(), ...(command === 'build' ? glitchtipPlugin(mode) : [])],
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
}));
