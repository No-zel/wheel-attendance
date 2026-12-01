import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'dotenv';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig(() => {
  const envFile = fileURLToPath(new URL('../../.env', import.meta.url));
  // Read server settings without copying server NODE_ENV/secrets into Vite's client environment.
  const serverEnv = existsSync(envFile) ? parse(readFileSync(envFile)) : {};
  const proxyTarget =
    process.env.API_PROXY_TARGET ??
    serverEnv.API_PROXY_TARGET ??
    `http://127.0.0.1:${process.env.PORT ?? serverEnv.PORT ?? 3000}`;
  return {
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            react: ['react', 'react-dom', 'react-router-dom'],
            realtime: ['socket.io-client'],
            motion: ['motion/react'],
            qr: ['qrcode'],
          },
        },
      },
    },
    server: {
      proxy: {
        '/api': proxyTarget,
        '/socket.io': { target: proxyTarget, ws: true },
      },
    },
  };
});
