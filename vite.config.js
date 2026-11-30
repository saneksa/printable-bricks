import { defineConfig } from 'vite';

// Время сборки фиксируется один раз при запуске Vite (yarn build или yarn start) и подставляется
// в код вместо __BUILD_TIME__. Плашку в углу страницы рисует src/js/build-stamp.js.
const buildTime = new Date().toISOString();

export default defineConfig({
  base: '/',
  define: {
    __BUILD_TIME__: JSON.stringify(buildTime),
  },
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
