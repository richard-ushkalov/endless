// Картинки, которые едут внутри файла игры: снимки растений и покрытий в WebP.
import * as THREE from 'three';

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
      const t = new THREE.Texture(img);
      if (srgb.includes(name)) t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = 4;
      t.needsUpdate = true;
      out[name] = t;
    }),
  );
  return out;
}
