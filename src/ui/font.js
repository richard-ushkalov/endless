// Шрифты игры: ими набрано всё — меню, запись камеры, приборы, дорожные знаки, вывески. Оба лежат внутри файла
// (assets/fonts), поэтому на любом компьютере картинка одна и та же.
/** Узкий дорожный гротеск: цифры, заголовки, знаки, приборы */
export const DASH = 'Dash,"DIN Alternate","Arial Narrow",Arial,sans-serif';
/** Моноширинный: служебная строка камеры */
export const CAM = 'Cam,Menlo,Consolas,monospace';

/** Дождаться шрифтов: без этого canvas молча рисует системным */
export const loadFonts = () =>
  Promise.all(
    ['400 20px Dash', '700 20px Dash', '500 20px Cam', '700 20px Cam'].map(f => document.fonts.load(f, 'Шашки 64')),
  ).catch(() => {});
