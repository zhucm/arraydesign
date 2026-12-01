import { defineConfig } from 'vite';

export default defineConfig({
  base: '/arraydesign/',
  build: {
    rollupOptions: {
      onwarn(warning,defaultHandler) {
        if(warning.plugin==='vite:resolve' && /Module "(?:fs|path|crypto)" has been externalized for browser compatibility/.test(warning.message) && warning.message.includes('@techstark/opencv-js/dist/opencv.js')) return;
        defaultHandler(warning);
      },
    },
  },
});
