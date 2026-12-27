// Картинки, которые едут внутри файла игры: снимки растений и покрытий в WebP.
import * as THREE from 'three';
import { Q } from './quality.js';

/** Поверхности: плитка повторяется в обе стороны. Остальные картинки — листы с предметами */
const TILES = ['asphalt'];

const small = img =>
  createImageBitmap(img, {
    resizeWidth: img.width * Q.atlas,
    resizeHeight: img.height * Q.atlas,
    resizeQuality: 'high',
    imageOrientation: 'flipY',
    premultiplyAlpha: 'none',
  });

/** Распаковать все картинки. srgb — в каких из них цвет, остальные — нормали и маски */
export async function loadPictures(srgb) {
  const box = document.getElementById('pictures'),
    all = JSON.parse(box.textContent),
    out = {};
  box.remove(); // строка в несколько мегабайт больше не нужна
  await Promise.all(
    Object.entries(all).map(async ([name, b64]) => {
      const img = new Image();
      img.src = 'data:image/webp;base64,' + b64;
      await img.decode();
      const t = new THREE.Texture(Q.atlas < 1 ? await small(img) : img);
      t.onUpdate = () => {
        t.source.data = null; // видеокарта забрала картинку, распакованная копия не нужна
        t.onUpdate = null;
      };
      if (srgb.includes(name)) t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = 4;
      if (TILES.some(k => name.startsWith(k + '-'))) {
        t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = 8;
      }
      t.needsUpdate = true;
      out[name] = t;
    }),
  );
  return out;
}
