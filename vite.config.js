import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  // Воркер OpenSCAD — ES-модуль с top-level await; iife-формат по умолчанию его не поддерживает.
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
});
