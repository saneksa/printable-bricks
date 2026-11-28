// Воркер OpenSCAD. ОДИН воркер = ОДНО построение.
// Экземпляр OpenSCAD в этой сборке одноразовый: второй вызов callMain() в том же экземпляре падает.
// Поэтому клиент (render-client.js) после каждого результата завершает воркер и для следующего
// построения создаёт новый (это дёшево: 40–140 мс).
//
// Протокол:
//   воркер → страница: { type: 'ready' }                                   — движок загружен
//   страница → воркер: { id, source, defs }                                — запустить построение
//   воркер → страница: { type: 'result', id, rc, ms, stl, log }            — результат (stl — ArrayBuffer бинарного STL или null)
//   воркер → страница: { type: 'fatal', message }                          — движок не смог запуститься
// Файлы движка лежат в public/vendor/openscad и в бандл не попадают: воркер загружает их по URL
// во время выполнения. @vite-ignore запрещает Vite пытаться разрешить этот импорт на сборке —
// он остаётся рантайм-запросом к корню домена (в dev public-файлы тоже отдаются от корня).
const OpenSCAD = (await import(/* @vite-ignore */ new URL('/vendor/openscad/openscad.js', import.meta.url).href)).default;

const log = [];
let instance;
try {
  instance = await OpenSCAD({
    noInitialRun: true,
    noExitRuntime: true,
    print: text => log.push(text),
    printErr: text => log.push(text),
  });
} catch (error) {
  postMessage({ type: 'fatal', message: `Не удалось запустить движок OpenSCAD:${error && error.message ? ' ' + error.message : ''}` });
  throw error;
}
postMessage({ type: 'ready' });

self.onmessage = (event) => {
  const { id, source, defs } = event.data;
  log.length = 0;
  instance.FS.writeFile('/input.scad', source);
  // --backend=Manifold — быстрый движок (CGAL в 60 раз медленнее); --export-format=binstl — компактный бинарный STL.
  const args = ['/input.scad', '--backend=Manifold', '--export-format=binstl'];
  for (const def of defs) args.push('-D', def);
  args.push('-o', '/out.stl');
  const started = performance.now();
  let rc;
  try {
    rc = instance.callMain(args);
  } catch (error) {
    postMessage({ type: 'result', id, rc: -1, ms: Math.round(performance.now() - started), stl: null, log: log.join('\n') });
    return;
  }
  const ms = Math.round(performance.now() - started);
  let stl = null;
  if (rc === 0) {
    try {
      const bytes = new Uint8Array(instance.FS.readFile('/out.stl', { encoding: 'binary' }));
      // Передавать можно только «целый» ArrayBuffer; если вернулся срез — копируем.
      stl = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
    } catch (error) {
      rc = -2;
      log.push(`ERROR: OpenSCAD не создал файл STL in file engine`);
    }
  }
  postMessage({ type: 'result', id, rc, ms, stl, log: log.join('\n') }, stl ? [stl] : []);
};
