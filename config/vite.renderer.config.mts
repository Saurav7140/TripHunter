import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Dev needs inline scripts (React refresh) and a websocket (hot reload); the packaged app gets neither.
const csp = (dev: boolean) =>
  [
    "default-src 'none'",
    `script-src 'self'${dev ? " 'unsafe-inline'" : ''}`,
    `style-src 'self'${dev ? " 'unsafe-inline'" : ''}`,
    "font-src 'self'",
    "img-src 'self' data:",
    `connect-src ${dev ? "'self' ws:" : "'none'"}`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

// https://vitejs.dev/config
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) },
  },
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'csp',
      transformIndexHtml: (html, ctx) =>
        html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp(!!ctx.server)}" />`,
        ),
    },
  ],
});
