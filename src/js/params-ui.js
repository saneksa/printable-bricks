// Панель параметров: строит элементы управления по схеме (блоки — PARAM_SCHEMA с группами,
// Lego — своя схема с группами, ж/д — плоская схема из railway-params.js) и сообщает
// приложению о каждом изменении через set(key, value). Значения берутся через get(key).
// Три вида полей: number (ползунок + число), select (выпадающий список), bool (флажок).
// Видимость строки на лету определяет isVisible(key): у ж/д показываются только параметры
// выбранного типа детали.
// createParamsPanel(container, { schema, groupOrder?, groupLabels?, get, set, isVisible })
//   schema         → список записей {key, kind?, label, default, options?, min/max/step?, help?, unit?, group?}
//   groupOrder     → порядок групп (если у записей есть поле group)
//   groupLabels    → { ключ группы: название }; группа «expert» сворачивается в details
//   get(key)       → текущее значение параметра
//   set(key, value)→ записать новое значение (вызывается на каждое изменение поля)
//   isVisible(key) → (необязательно) показывать ли строку; переоценивается в refresh()
// Возвращает { refresh() } — обновить поля и видимость после внешнего изменения значений.
export function createParamsPanel(container, { schema, groupOrder, groupLabels, get, set, isVisible }) {
  const rows = new Map(); // key → { row, range?, number?, select?, checkbox? }
  const useGroups = !!(groupOrder && groupLabels && schema.some(p => p.group));

  function setVisible(row, key) {
    row.style.display = isVisible && !isVisible(key) ? 'none' : '';
  }

  function buildNumberRow(param) {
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
    range.addEventListener('input', () => { number.value = range.value; apply(range.value); });
    number.addEventListener('input', () => { range.value = number.value; apply(number.value); });

    row.append(head, range, help);
    rows.set(param.key, { row, range, number });
    return row;
  }

  function buildSelectRow(param) {
    const row = document.createElement('div');
    row.className = 'param';

    const head = document.createElement('div');
    head.className = 'param__head';
    const label = document.createElement('label');
    label.htmlFor = `p-${param.key}`;
    label.textContent = param.label;
    head.append(label);

    const select = document.createElement('select');
    select.id = `p-${param.key}`;
    for (const option of param.options) {
      const el = document.createElement('option');
      el.value = String(option.value);
      el.textContent = option.label;
      select.append(el);
    }
    select.addEventListener('change', () => set(param.key, select.value));

    row.append(head, select);
    if (param.help) {
      const help = document.createElement('p');
      help.className = 'param__help';
      help.textContent = param.help;
      row.append(help);
    }
    rows.set(param.key, { row, select });
    return row;
  }

  function buildBoolRow(param) {
    const row = document.createElement('div');
    row.className = 'param';

    const label = document.createElement('label');
    label.className = 'param__bool';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = `p-${param.key}`;
    checkbox.addEventListener('change', () => set(param.key, checkbox.checked));
    const text = document.createElement('span');
    text.textContent = param.label;
    label.append(checkbox, text);

    row.append(label);
    if (param.help) {
      const help = document.createElement('p');
      help.className = 'param__help';
      help.textContent = param.help;
      row.append(help);
    }
    rows.set(param.key, { row, checkbox });
    return row;
  }

  function buildRow(param) {
    const kind = param.kind || 'number';
    if (kind === 'select') return buildSelectRow(param);
    if (kind === 'bool') return buildBoolRow(param);
    return buildNumberRow(param);
  }

  container.replaceChildren();
  if (useGroups) {
    for (const group of groupOrder) {
      const params = schema.filter(p => p.group === group);
      if (!params.length) continue;
      let parent = container;
      if (group === 'expert') {
        parent = document.createElement('details');
        parent.className = 'more';
        const summary = document.createElement('summary');
        summary.textContent = groupLabels[group];
        parent.appendChild(summary);
        container.appendChild(parent);
      } else {
        const title = document.createElement('h3');
        title.className = 'param-group';
        title.textContent = groupLabels[group];
        container.appendChild(title);
      }
      for (const param of params) parent.appendChild(buildRow(param));
    }
  } else {
    for (const param of schema) container.appendChild(buildRow(param));
  }

  function refresh() {
    for (const [key, elements] of rows) {
      const value = get(key);
      if (elements.range) {
        elements.range.value = String(value);
        elements.number.value = String(value);
      }
      if (elements.select) elements.select.value = String(value);
      if (elements.checkbox) elements.checkbox.checked = !!value;
      setVisible(elements.row, key);
    }
  }
  refresh();
  return { refresh };
}
