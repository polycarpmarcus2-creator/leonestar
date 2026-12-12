const CELL = 62;
let grid;
let active = new Set();
let resizeTimer;

export function initTileGrid() {
  if (grid) return;
  grid = document.createElement('div');
  grid.className = 'tile-grid-bg';
  grid.setAttribute('aria-hidden', 'true');
  document.body.prepend(grid);

  const build = () => {
    const columns = Math.ceil(window.innerWidth / CELL) + 1;
    const rows = Math.ceil(window.innerHeight / CELL) + 1;
    grid.style.setProperty('--tile-size', `${CELL}px`);
    grid.style.gridTemplateColumns = `repeat(${columns}, ${CELL}px)`;
    grid.replaceChildren();
    const frag = document.createDocumentFragment();
    for (let i = 0; i < columns * rows; i += 1) {
      const tile = document.createElement('span');
      tile.className = 'tile-grid-cell';
      tile.dataset.index = String(i);
      frag.append(tile);
    }
    grid.append(frag);
    grid.dataset.columns = String(columns);
  };

  const resetActive = () => {
    active.forEach(tile => tile.classList.remove('is-active'));
    active.clear();
  };

  const onMove = event => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    resetActive();
    const columns = Number(grid.dataset.columns);
    const centerX = Math.floor(event.clientX / CELL);
    const centerY = Math.floor(event.clientY / CELL);
    const cells = grid.children;
    for (let y = centerY - 1; y <= centerY + 1; y += 1) {
      for (let x = centerX - 1; x <= centerX + 1; x += 1) {
        if (x < 0 || y < 0 || x >= columns) continue;
        const tile = cells[y * columns + x];
        if (!tile) continue;
        const dx = (x * CELL + CELL / 2 - event.clientX) / CELL;
        const dy = (y * CELL + CELL / 2 - event.clientY) / CELL;
        tile.style.setProperty('--rx', `${Math.max(-18, Math.min(18, dy * -9))}deg`);
                tile.style.setProperty('--ry', `${Math.max(-18, Math.min(18, dx * 9))}deg`);
        tile.style.setProperty('--lift', `${Math.max(1, 7 - Math.hypot(dx, dy) * 2)}px`);
        tile.classList.add('is-active');
        active.add(tile);
      }
    }
  };

  build();
  document.addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerleave', resetActive, { passive: true });
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resetActive(); build(); }, 120);
  }, { passive: true });
}

