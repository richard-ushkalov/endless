// Headless Chromium для тестов: берёт самую новую версию из тех, что уже скачал Playwright, а если её нет — Chrome или Edge,
// установленные в системе. CHROMIUM=путь — взять другой браузер. GL=metal|gl|vulkan|d3d11|swiftshader — чем рисовать:
// swiftshader рисует процессором, без видеокарты. BOOT_MS — сколько ждать загрузки страницы.
const { chromium } = require('playwright-core');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CACHE = { darwin: 'Library/Caches', linux: '.cache', win32: 'AppData/Local' };
const DRAW = { darwin: 'metal', linux: 'swiftshader', win32: 'd3d11' };
const NAMES = ['chrome-headless-shell', 'headless_shell'].flatMap(n => [n, n + '.exe']);
const SYSTEM = {
  win32: [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ],
  linux: ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
};
const ls = dir => (fs.existsSync(dir) ? fs.readdirSync(dir).map(f => path.join(dir, f)) : []);
const version = dir => +dir.split('-').pop();

const cache =
  process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), CACHE[process.platform] || '.cache', 'ms-playwright');
const found =
  process.env.CHROMIUM ||
  ls(cache)
    .filter(dir => path.basename(dir).startsWith('chromium_headless_shell-'))
    .sort((a, b) => version(b) - version(a))
    .flatMap(dir => ls(dir).flatMap(sub => NAMES.map(name => path.join(sub, name))))
    .find(file => fs.existsSync(file)) ||
  (SYSTEM[process.platform] || []).find(file => fs.existsSync(file));

const gl = process.env.GL || DRAW[process.platform] || 'swiftshader';
const soft = gl === 'swiftshader';

module.exports = (args = []) => {
  if (!found)
    throw new Error('нет ни headless Chromium, ни Chrome: npx playwright-core install chromium-headless-shell');
  return chromium.launch({
    executablePath: found,
    headless: true,
    args: [
      `--use-angle=${gl}`,
      ...(soft ? ['--enable-unsafe-swiftshader'] : ['--enable-gpu', '--ignore-gpu-blocklist']),
      '--mute-audio',
      ...args,
    ],
  });
};
module.exports.soft = soft;
/** Сколько ждать, пока страница соберёт шейдеры. Direct3D собирает их втрое дольше Metal, а тесты идут пачкой */
module.exports.boot = +process.env.BOOT_MS || (soft || gl === 'd3d11' ? 120000 : 25000);
/** Жалоба драйвера на скорость, а не ошибка игры: появляется при отрисовке процессором */
module.exports.noise = text => text.includes('GL Driver Message') && text.includes('Performance');
