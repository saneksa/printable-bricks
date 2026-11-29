import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  // no-store: некоторые сборки Chromium отдают модули из кэша памяти даже после
  // перезагрузки вкладки, и правки не попадают на страницу.
  server: {
    headers: { 'Cache-Control': 'no-store' },
  },
  // Воркер OpenSCAD — ES-модуль с top-level await; iife-формат по умолчанию его не поддерживает.
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
  },
});
