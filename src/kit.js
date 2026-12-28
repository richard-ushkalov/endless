// Общий набор: модели, текстуры, uniforms и мир. Всё, что нужно и игре, и рендеру.
import * as THREE from 'three';
import { loadModels } from './draw/assets.js';
import { makeNoise } from './draw/glsl.js';
import { use } from './draw/quality.js';
import { Works } from './road/works.js';
import { Police } from './police/police.js';
import { Flares } from './draw/flare.js';
import { Taxi } from './traffic/taxi.js';
import { decalAtlas, OwnPlate, signAtlas } from './draw/textures.js';
import { loadPictures } from './draw/pictures.js';
import { neonAtlas } from './draw/neon.js';
import { adAtlas } from './draw/ads.js';
import { World } from './road/world.js';
import { Net } from './road/second.js';
import { Side } from './road/side.js';
import { foliage } from './road/parts/wood.js';
import { Litter } from './view/litter.js';
import { Cockpit } from './cabin/cockpit.js';
import { Pipeline } from './draw/render.js';
import { Track } from './road/track.js';
import { Surface } from './sim/surface.js';
import { chassis } from './sim/specs.js';
import { shapeOf } from './sim/shape.js';
import { Fx } from './draw/fx.js';
import { Rain } from './water/rain.js';
import { Splash } from './water/splash.js';
import { Hull } from './water/hull.js';
import { Beads } from './water/beads.js';
import { Skin } from './water/skin.js';
import { Panes } from './water/panes.js';
import { Wipers } from './water/wipers.js';
import { Contact } from './water/contact.js';
import { Marks } from './draw/marks.js';
import { Shafts } from './draw/shafts.js';
import { Shade } from './draw/shade.js';
import { paintRoad } from './road/marking.js';
import { Canvas, LOT_SHEETS } from './road/canvas.js';
import { YARD } from './road/road.js';
import { paintYard } from './road/yard.js';
import { lotNear } from './road/lot.js';
import { Flow } from './water/flow.js';
import { Flood, STEP } from './sim/flood.js';
import { addBags } from './cabin/bag.js';
import { lampTable } from './draw/lamps.js';
import { beamTable, BEAMS } from './draw/beam.js';
import { shopTable } from './draw/street.js';
import { plateAtlas } from './draw/plates.js';
import { Board, cafeAtlas } from './draw/cafe.js';
import { SPOTS, Spots } from './view/spots.js';
import { Crowd } from './people/crowd.js';
import { loadFonts } from './ui/font.js';

/** Вода под колесом по расчёту: how = 'under' — глубина лужи, 0…1, 'depth' — в метрах, столько воды выдавит шина */
const water = (flood, lot, how) => {
  const T = flood.surface.road;
  return (x, s) => (x > 10.7 && lotNear(s) && T.paved(x, s) ? lot[how](x, s) : flood[how](x, s) * T.val('WET', s));
};
/** level(gl) — на каком уровне качества собирать картинку */
export async function makeKit(canvas, seed, level) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  const gl = renderer.getContext();
  use(level(gl));
  // Число «одно на весь треугольник» (flat) WebGL берёт у последней вершины, а Direct3D и Metal — у первой. Чтобы угодить WebGL,
  // браузер ставит на Windows лишний проход геометрии, а на Mac переписывает список вершин. У нас такие числа одинаковы у
  // всех вершин, поэтому просим брать у первой
  gl.getExtension('WEBGL_provoking_vertex')?.provokingVertexWEBGL(0x8e4d);
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.sortObjects = true;
  if (DEV)
    renderer.debug.onShaderError = (gl, p, v, f) => {
      const log = s => {
        const src = gl.getShaderSource(s).split('\n'),
          l = gl.getShaderInfoLog(s) || '';
        return l
          .split('\n')
          .slice(0, 6)
          .map(x => {
            const m = x.match(/0:(\d+)/);
            return (
              x +
              (m
                ? '\n   >> ' +
                  src
                    .slice(m[1] - 1, +m[1])
                    .join('\n')
                    .slice(0, 400)
                : '')
            );
          })
          .join('\n');
      };
      console.error('SHADER', gl.getProgramInfoLog(p), '\nVS', log(v), '\nFS', log(f));
    };
  const [models, pic] = await Promise.all([loadModels(), loadPictures(['flora', 'people']), loadFonts()]);
  addBags(models.hero.geo, 18);
  for (const t of ['hero', 'sedan', 'hatch', 'suv', 'old', 'van', 'truck', 'bus']) shapeOf(chassis(t, models[t].meta)); // формы кузовов считаем заранее, чтобы первый удар не дёрнул кадр
  const track = new Track(seed),
    F = v => ({ value: v });
  const shared = {
    tRoad: F(track.tex),
    tRel: F(track.rel),
    uRd: F(track.rd),
    uFace: F(1),
    tNoise: F(makeNoise(THREE)),
    tCube: F(null), // снимок улицы вокруг своей машины, см. around() в render.js
    uCube: F(0),
    tLamp: F(lampTable()),
    tShop: F(shopTable()),
    uCross: F(new THREE.Vector4()),
    uCam: F(new THREE.Vector3()),
    uS: F(0),
    uTime: F(0),
    uMirror: F(1),
    uCheap: F(0),
    uShade: F(0),
    tShade: F(null),
    tWater: F(null),
    tRing: F(null),
    uPool: F(new THREE.Vector2()),
    uWet: F(1),
    uRes: F(new THREE.Vector2(1, 1)),
    uTun: F(new THREE.Vector2(1e6, 1e6)),
    uFork: F(new THREE.Vector4(1e6, 0, 0, 0)),
    uSpan: F(new THREE.Vector2(-1e6, 1e6)),
    uDeck: F(new THREE.Vector2(1e6, 1e6)),
    uXoff: F(0),
    uBeam: F(new THREE.Vector4(0, 0.65, -2.2, 0)),
    uBeamI: F(new THREE.Vector4(1, 0, 0)),
    uHead: F([new THREE.Vector4(-0.62, 0.65, -2.2, 1), new THREE.Vector4(0.62, 0.65, -2.2, 1)]), // лампы: место и сила
    tBeam: F(beamTable()),
    uBmP: F(Array.from({ length: BEAMS }, () => new THREE.Vector4())), // чужие фары, см. view/heads.js
    uBmD: F(Array.from({ length: BEAMS }, () => new THREE.Vector4(0, 1, 0, 0))),
    uBmK: F(Array.from({ length: BEAMS }, () => new THREE.Vector4(0.6, 1, 1, -1))),
    uBmC: F(Array.from({ length: BEAMS }, () => new THREE.Vector3(1, 1, 1))),
    uBmN: F(0),
    uFlash: F(0),
    uShot: F(new THREE.Vector4(0, 6, 0, 0)),
    uShotC: F(new THREE.Vector4(1, 1, 1, 9)),
    tTramp: F(null),
    uDeep: F(new THREE.Vector2(-60, -60)), // на сколько метров фары заехали в рожь: слева и справа
    uJoin: F(new THREE.Vector2(0, 0)), // перекрёсток: метров до него; 1 — мы на главной, 2 — на боковой
    uMe: F(new THREE.Vector2()), // где своя машина в осях этой дороги: поперёк и вдоль
    tCarpet: F(null), // листва и хвоя на земле: четыре слоя
    uBolt: F(new THREE.Vector4()),
    uShiver: F(new THREE.Vector2()),
    uSpotN: F(0),
    uSpot: F(Array.from({ length: SPOTS }, () => new THREE.Vector4())),
    uSpotC: F(Array.from({ length: SPOTS }, () => new THREE.Vector4())),
    uOver: F(new THREE.Vector2(1e6, 0)),
    uFill: F(0),
    uAir: F(new THREE.Vector4(0, 0, 0, 1)), // ветер: вправо и назад по дороге, м/с; порыв 0…1; сила дождя
  };
  const surface = new Surface(track),
    flood = new Flood(surface),
    tarmac = new Canvas(renderer, shared, flood, { art: paintRoad(track) }),
    // стартовая площадка: то же самое со своим износом, краской и водой
    left = LOT_SHEETS[0].x0,
    lotFlood = new Flood(surface, YARD, left, Math.round((LOT_SHEETS[0].dx * 1024) / STEP)),
    lot = new Canvas(renderer, shared, lotFlood, { sheets: LOT_SHEETS, art: paintYard, on: [20, 38] }),
    lotTop = { ...lot.u, tWater: F(null), tRing: F(null), uPool: F(new THREE.Vector2()) };
  tarmac.flow = new Flow(renderer, tarmac, shared);
  lot.flow = new Flow(renderer, lot, lotTop);
  lot.pool = lotTop.uPool;
  Object.assign(shared, tarmac.u); // полотно дороги: его читает шейдер асфальта
  const green = foliage();
  shared.tCarpet.value = green.carpet;
  const scene = new THREE.Scene(),
    kit = {
      renderer,
      models,
      track,
      shared,
      scene,
      views: [],
      plain: [], // f(on): перейти на модели попроще, пока рисуем зеркало или отражение, и вернуться
      decal: decalAtlas(),
      surface,
      flood,
      tarmac,
      lot,
      lotFlood,
      flow: tarmac.flow, // та вода, в которой сейчас едем: дороги или площадки
      pud: water(flood, lotFlood, 'under'),
      deep: water(flood, lotFlood, 'depth'),
      board: new Board(), // строка с рекордом над входом в кафе
    };
  const tex = {
    sign: signAtlas(),
    neon: neonAtlas(),
    ad: adAtlas(),
    plate: plateAtlas(),
    cafe: cafeAtlas(),
    board: kit.board.tex,
    pic,
    wood: green,
    lot: lotTop,
  };
  kit.world = new World(scene, shared, tex);
  kit.net = new Net(kit, tex);
  kit.side = new Side(kit, tex);
  kit.litter = new Litter(kit.world, { ...shared, uBase: kit.world.base }, green);
  kit.plate = new OwnPlate(renderer, kit.decal);
  kit.spots = new Spots(shared);
  kit.fx = new Fx(scene, shared);
  kit.rain = new Rain(scene, shared);
  kit.splash = new Splash(scene, shared);
  // своя машина под водой: её форма, капли на ней, их вид снаружи и на стёклах, щётки и всё, что в неё попадает
  kit.hull = new Hull(models.hero.geo, models.hero.meta);
  kit.panes = new Panes(shared.tNoise.value);
  kit.wipers = new Wipers();
  kit.beads = new Beads(kit.hull, kit.panes);
  kit.skin = new Skin(scene, shared, kit.beads);
  kit.contact = new Contact(kit);
  kit.marks = new Marks(scene, shared);
  kit.shafts = new Shafts(scene, shared);
  kit.works = new Works(kit);
  kit.police = new Police(kit);
  kit.flare = new Flares(scene, shared);
  kit.taxi = new Taxi(kit);
  kit.crowd = new Crowd(scene, shared, models, pic.people);
  kit.plain.push(on => kit.crowd.plain(on));
  for (const W of [kit.world, kit.side.W]) kit.plain.push(on => W.woods.plain(on));
  kit.plain.push(on => kit.world.crop.plain(on));
  kit.shade = new Shade(kit);
  kit.pipe = new Pipeline(renderer, kit);
  kit.cockpit = new Cockpit(models, shared, kit.pipe.cabScene, scene, kit.panes);
  return kit;
}
