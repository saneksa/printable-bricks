# Сторонние компоненты

Этот проект использует сторонние библиотеки и движки. Ниже — их лицензии и источники.
Этот файл копируется в собранную версию сайта (папка `dist/`) вместе со всеми уведомлениями.

## three.js

- Версия: r187 (npm-пакет `three@0.187.0`)
- Лицензия: MIT
- Копирайт: Copyright © 2010—2026 three.js authors
- Источник: https://github.com/mrdoob/three.js

Текст лицензии MIT входит в состав npm-пакета `three` (файл `LICENSE`) и воспроизводится ниже.

```
The MIT License

Copyright © 2010-2026 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## OpenSCAD (движок WebAssembly)

- Файлы: `vendor/openscad/openscad.js` и `vendor/openscad/openscad.wasm`
- Версия: пакет `openscad-playground@2.4.0`, движок `OpenSCAD version 2025.03.25.wasm24456`
- Лицензия: GPL-2.0-or-later
- Источники:
  - https://github.com/openscad/openscad-playground (файлы `package/dist/wasm/`)
  - https://github.com/openscad/openscad
  - https://openscad.org

Файлы движка распространяются без изменений, рядом лежит уведомление `vendor/openscad/NOTICE.txt`.
Движок выполняется отдельной программой в отдельном веб-воркере и не включается в сборку кода
сайта; связь с остальным кодом — только через `postMessage`. Исходный код движка доступен
по ссылкам выше; соответствие сборки версии указано в этом файле и в NOTICE.txt.
