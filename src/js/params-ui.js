// Панель параметров: строит элементы управления по схеме PARAM_SCHEMA (scad-params.js)
// и сообщает приложению о каждом изменении через set(key, value). Значения берутся через get(key).
import { PARAM_SCHEMA, GROUP_ORDER, GROUP_LABELS } from './scad-params.js';

// createParamsPanel(container, { get, set })
//   get(key)        → текущее значение параметра (число)
//   set(key, value) → записать новое значение (вызывается на каждое движение ползунка)
// Возвращает { refresh() } — обновить поля после внешнего изменения значений (сброс, загрузка сохранения).
export function createParamsPanel(container, { get, set }) {
  const inputs = new Map(); // key → { range, number }

  function buildRow(param) {
    const row = document.createElement('div');
    row.className = 'param';

    const head = document.createElement('div');
    head.className = 'param__head';
    const label = document.createElement('label');
    label.htmlFor = `p-${param.key}`;
    label.textContent = param.unit ? `${param.label}, ${param.unit}` : param.label;
    const number = document.createElement('input');
    number.type = 'number';
    number.id = `p-${param.key}`;
    number.step = param.step;
    head.append(label, number);

    const range = document.createElement('input');
    range.type = 'range';
    range.min = param.min;
    range.max = param.max;
    range.step = param.step;
    range.setAttribute('aria-label', param.label);

    const help = document.createElement('p');
    help.className = 'param__help';
    help.textContent = param.help;

    // Числовое поле не ограничиваем min/max: значения за пределами ползунка допустимы,
    // а невозможные сочетания скрипт отклонит понятным сообщением.
    const apply = raw => {
      const value = Number(raw);
      if (raw !== '' && Number.isFinite(value)) set(param.key, value);
    };
    // Ползунок и число показывают одно и то же значение: двигаем ползунок — число обновляется, и наоборот.
    range.addEventListener('input', () => { number.value = range.value; apply(range.value); });
    number.addEventListener('input', () => { range.value = number.value; apply(number.value); });

    row.append(head, range, help);
    inputs.set(param.key, { range, number });
    return row;
  }

  container.replaceChildren();
  for (const group of GROUP_ORDER) {
    const params = PARAM_SCHEMA.filter(p => p.group === group);
    if (!params.length) continue;
    let parent = container;
    if (group === 'expert') {
      parent = document.createElement('details');
      parent.className = 'more';
      const summary = document.createElement('summary');
      summary.textContent = GROUP_LABELS[group];
      parent.appendChild(summary);
      container.appendChild(parent);
    } else {
      const title = document.createElement('h3');
      title.className = 'param-group';
      title.textContent = GROUP_LABELS[group];
      container.appendChild(title);
    }
    for (const param of params) parent.appendChild(buildRow(param));
  }

  function refresh() {
    for (const [key, { range, number }] of inputs) {
      const value = get(key);
      range.value = String(value);
      number.value = String(value);
    }
  }
  refresh();
  return { refresh };
}
