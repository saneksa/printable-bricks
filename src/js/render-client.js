// Клиент движка: запускает построение в свежем воркере. «Побеждает последний»:
// если предыдущее построение ещё идёт, его воркер завершается (вместе с памятью) и запускается новое.
import { extractErrorMessage } from './scad-params.js';

export class RenderClient {
  constructor() {
    this.seq = 0;
    this.current = null;
  }

  get busy() {
    return this.current !== null;
  }

  // source — текст .scad; defs — массив строк «имя=значение» (buildDefs); onResult — callback с результатом:
  //   { id, ok, rc, ms, totalMs, readyMs, stl: ArrayBuffer|null, message: string|null, log: string, fatal: boolean }
  //   ok === true   → в stl лежит бинарный STL, соответствующий ТЕКУЩИМ настройкам
  //   ok === false, fatal === false  → скрипт отклонил настройки; в message — текст для пользователя
  //                                    (например, сообщение assert из скрипта)
  //   ok === false, fatal === true   → сам движок не запустился (файлы vendor/openscad недоступны и т. п.);
  //                                    в message — описание сбоя
  render(source, defs, onResult) {
    this.cancel();
    const id = ++this.seq;
    const started = performance.now();
    // Путь к воркеру обязан быть литералом в выражении new Worker(new URL(...)): только такой
    // паттерн Vite замечает на сборке и выносит воркер отдельным чанком (в dev файл отдаётся
    // с трансформацией). Передавать адрес через переменную нельзя — сборка его не перепишет.
    const worker = new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' });
    const job = { id, worker, cancelled: false, readyMs: null };
    this.current = job;
    const finish = result => {
      if (job.cancelled) return;
      this.current = null;
      worker.terminate();
      onResult({ id, totalMs: Math.round(performance.now() - started), readyMs: job.readyMs, ...result });
    };
    worker.onmessage = event => {
      const data = event.data;
      if (data.type === 'ready') {
        job.readyMs = Math.round(performance.now() - started);
        worker.postMessage({ id, source, defs });
      } else if (data.type === 'result') {
        const ok = data.rc === 0 && data.stl && data.stl.byteLength > 84;
        finish({ ok, fatal: false, rc: data.rc, ms: data.ms, stl: ok ? data.stl : null, log: data.log || '',
          message: ok ? null : extractErrorMessage(data.log || '', data.rc) });
      } else if (data.type === 'fatal') {
        finish({ ok: false, fatal: true, rc: -1, ms: 0, stl: null, log: '', message: data.message });
      }
    };
    worker.onerror = event => finish({ ok: false, fatal: true, rc: -1, ms: 0, stl: null, log: '',
      message: `Ошибка движка OpenSCAD: ${event.message || 'неизвестная'}` });
    return id;
  }

  cancel() {
    if (!this.current) return;
    this.current.cancelled = true;
    this.current.worker.terminate();
    this.current = null;
  }
}
