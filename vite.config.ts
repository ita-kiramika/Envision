import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' so the build works from any path (Wix iframe, subfolder, CDN).
export default defineConfig({
  plugins: [react()],
  base: './',
});
