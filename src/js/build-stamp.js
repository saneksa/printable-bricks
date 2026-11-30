// Плашка «Сборка: дата, время» в правом нижнем углу. Время не задаётся вручную:
// Vite подставляет его из vite.config.js (define __BUILD_TIME__) при каждой сборке.
/* global __BUILD_TIME__ */
const builtAt = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : null;
const formatter = new Intl.DateTimeFormat('ru-RU', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export function mountBuildStamp() {
  const date = new Date(builtAt);
  if (!builtAt || Number.isNaN(date.getTime())) return;
  const stamp = document.createElement('time');
  stamp.className = 'build-stamp';
  stamp.dateTime = date.toISOString();
  stamp.textContent = `Сборка: ${formatter.format(date)}`;
  stamp.title = `Сайт собран ${formatter.format(date)}`;
  document.body.append(stamp);
}
