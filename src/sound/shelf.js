// Полка со своей музыкой: выбранные файлы остаются в браузере и ждут следующего запуска. Наружу ничего не уходит.
const NAME = 'shashki',
  BOX = 'music',
  LIMIT = 400e6; // больше браузер может и не дать

function open() {
  return new Promise((ok, no) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(BOX, { autoIncrement: true });
    r.onsuccess = () => ok(r.result);
    r.onerror = no;
  });
}
const done = t =>
  new Promise((ok, no) => {
    t.oncomplete = ok;
    t.onerror = t.onabort = no;
  });

/** Запомнить файлы вместо прежних */
export async function keep(files) {
  try {
    const db = await open(),
      t = db.transaction(BOX, 'readwrite'),
      box = t.objectStore(BOX);
    box.clear();
    let sum = 0;
    for (const f of files) if ((sum += f.size) < LIMIT) box.add(f);
    await done(t);
    db.close();
  } catch {
    /* приватный режим или нет места: музыка доиграет до перезагрузки */
  }
}
/** Что запомнено с прошлого раза */
export async function kept() {
  try {
    const db = await open(),
      r = db.transaction(BOX).objectStore(BOX).getAll();
    await new Promise((ok, no) => {
      r.onsuccess = ok;
      r.onerror = no;
    });
    db.close();
    return r.result;
  } catch {
    return [];
  }
}
