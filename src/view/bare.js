// Пустая дорога: убрать со сцены всё, что относится к заезду, — машины, водителя, брызги, — и потом вернуть как было.
// Нужна мастерской и меню: там камера летит над дорогой, на которой никого нет.
export class Bare {
  constructor(kit) {
    this.kit = kit;
    this.hid = [];
  }
  hide() {
    const { scene, world, side, rain } = this.kit,
      keep = new Set([...world.own, side.group, rain.mesh]);
    for (const o of scene.children)
      if (!keep.has(o) && o.visible) {
        o.visible = false;
        this.hid.push(o);
      }
  }
  show() {
    for (const o of this.hid) o.visible = true;
    this.hid.length = 0;
  }
}
