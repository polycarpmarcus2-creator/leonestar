const ENTRANCE_KEY = 'aegisflowEntranceShown';

export function showBrandEntrance() {
  const splash = document.getElementById('brand-splash');
  if (!splash) return;
  let alreadyShown = false;
  try { alreadyShown = sessionStorage.getItem(ENTRANCE_KEY) === 'true'; } catch {}
  if (alreadyShown) { splash.remove(); return; }
  try { sessionStorage.setItem(ENTRANCE_KEY, 'true'); } catch {}

  const image = splash.querySelector('.brand-splash-image');
  let finished = false;
  let holdTimer;
  let safetyTimer;
  const finish = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(holdTimer);
    window.clearTimeout(safetyTimer);
    splash.classList.add('is-leaving');
    window.setTimeout(() => splash.remove(), 700);
  };
  const beginReveal = () => {
    if (finished || !image) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      splash.classList.add('is-reduced');
      holdTimer = window.setTimeout(finish, 900);
      return;
    }
    splash.classList.add('is-running');
    image.addEventListener('animationend', (event) => {
      if (event.animationName === 'logo-trace-reveal') holdTimer = window.setTimeout(finish, 850);
    }, { once: true });
  };
  if (!image) { finish(); return; }
  image.addEventListener('error', finish, { once: true });
  safetyTimer = window.setTimeout(finish, 8000);
  if (image.complete && image.naturalWidth > 0) beginReveal();
  else image.addEventListener('load', beginReveal, { once: true });
}
