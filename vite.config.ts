import { defineConfig } from 'vite';
import { bootPlugin } from './config/boot-plugin.ts';
import { contentPlugin } from './config/content-plugin.ts';
import { noticesPlugin } from './config/notices-plugin.ts';

export default defineConfig(({ command }) => {
  // The dev server shows every project. A production build leaves out the
  // ones marked "draft": true in content/projects.json.
  const content = contentPlugin({ includeUnpublished: command === 'serve' });
  return {
    // Relative base so the build works from any path on a static host.
    base: './',
    // The second plugin sets what the built page asks for first. See config/boot-plugin.ts.
    plugins: [content, bootPlugin({ images: () => content.api.thumbs(), slugs: () => content.api.slugs() }), noticesPlugin()],
    build: {
      target: 'es2022',
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 960,
    },
    // WATCH_POLL=1 is for places where file changes are not announced (some network drives, containers, WSL 1).
    server: { host: '127.0.0.1', watch: process.env.WATCH_POLL ? { usePolling: true, interval: 300 } : undefined },
    preview: { host: '127.0.0.1' },
  };
});
