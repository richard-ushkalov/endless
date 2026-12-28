// Аватарки таблицы рекордов: кадры из самой игры, едут внутри её файла. Отсюда их берут и холст с надписями, и страницы.
const box = document.getElementById('faces'),
  all = box ? JSON.parse(box.textContent) : {},
  made = {};
export const faceUrl = name => 'data:image/webp;base64,' + all[name];
/** Картинка для холста. Пока она распаковывается, рисовать нечего: проверь complete */
export function face(name) {
  if (!made[name]) (made[name] = new Image()).src = faceUrl(name);
  return made[name];
}
