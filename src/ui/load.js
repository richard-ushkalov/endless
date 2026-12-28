// Загрузка: снимки мест, которые строит игра, сменяют друг друга в рамке на чёрном. Этот код стоит в странице раньше
// моделей и самой игры, поэтому первый снимок виден, пока файл ещё качается. Дальше снимки листает браузер без кода:
// пока собираются шейдеры, страница замирает, а картинка — нет.
(() => {
  const box = document.getElementById('stills'),
    all = Object.entries(JSON.parse(box.textContent)),
    n = all.length,
    from = (Math.random() * n) | 0,
    node = document.createElement('div');
  node.className = 'load';
  node.setAttribute('role', 'status');
  node.setAttribute('aria-label', 'Загрузка');
  node.style.setProperty('--n', n);
  const frame = document.createElement('figure');
  for (let i = 0; i < n; i++) {
    const [name, data] = all[(from + i) % n],
      p = new Image();
    p.alt = '';
    p.dataset.k = name;
    p.style.setProperty('--i', i);
    p.src = 'data:image/webp;base64,' + data;
    frame.append(p);
  }
  node.append(frame, document.createElement('i'));
  document.getElementById('ui').append(node);
  box.remove();
})();
