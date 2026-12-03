// Адреса разделов приложения. Выбран хэш (#/...), а не обычные пути: сайт статический,
// и любой адрес должен открываться без серверных перенаправлений. Ссылки на фигуру
// (#m=...) — отдельный формат, его разбирает main.js.
//
// Канонические адреса:
//   #/blocks                  — вкладка «Блоки»
//   #/lego                    — Lego, одна деталь
//   #/lego/sets               — Lego, каталог наборов
//   #/lego/sets/<id>          — каталог с выбранным набором (кроме первого)
//   #/railway                 — железная дорога, одна деталь
//   #/railway/layout          — железная дорога, схема

export const ROUTE_PREFIX = '#/';

function decodePart(value) {
  try {
    return decodeURIComponent(value);
  } catch (error) {
    return value; // битое экранирование не должно ломать навигацию
  }
}

export function parseRoute(hash) {
  if (typeof hash !== 'string' || !hash.startsWith(ROUTE_PREFIX)) return null;
  const parts = hash.slice(ROUTE_PREFIX.length).split('/').filter(Boolean);
  if (!parts.length) return { model: 'blocks' };
  const [model, section, ...rest] = parts;

  if (model === 'blocks') {
    return parts.length === 1 ? { model: 'blocks' } : null;
  }
  if (model === 'lego') {
    if (parts.length === 1) return { model: 'lego', legoMode: 'piece' };
    if (section !== 'sets' || rest.length > 1) return null;
    return {
      model: 'lego',
      legoMode: 'sets',
      setId: rest[0] ? decodePart(rest[0]) : null,
    };
  }
  if (model === 'railway') {
    if (parts.length === 1) return { model: 'railway', railwayMode: 'piece' };
    if (section === 'layout' && rest.length === 0) return { model: 'railway', railwayMode: 'layout' };
    return null;
  }
  return null;
}

export function formatRoute({ model, legoMode, railwayMode, setId } = {}) {
  if (model === 'lego') {
    if (legoMode === 'sets') {
      return `${ROUTE_PREFIX}lego/sets${setId ? `/${encodeURIComponent(setId)}` : ''}`;
    }
    return `${ROUTE_PREFIX}lego`;
  }
  if (model === 'railway') {
    return railwayMode === 'layout' ? `${ROUTE_PREFIX}railway/layout` : `${ROUTE_PREFIX}railway`;
  }
  return `${ROUTE_PREFIX}blocks`;
}
