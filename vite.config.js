import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { tvPontoAssets } from './scripts/tvPontoAssets.js';

export default defineConfig({
  plugins: [react(), tvPontoAssets()],

  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: ['os.universal'],
  },

  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: ['os.universal'],
  },
});