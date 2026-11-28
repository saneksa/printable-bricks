// Скачивание файла из браузера (Blob → ссылка → клик). Работает без сервера.
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Отзывать URL сразу нельзя: некоторые браузеры начинают загрузку асинхронно.
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function saveStl(stl, filename) {
  saveBlob(new Blob([stl], { type: 'application/octet-stream' }), filename);
}

export function saveText(text, filename) {
  saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), filename);
}
