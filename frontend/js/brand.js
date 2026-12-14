const LOGO_SRC = '/assets/images/aegisflow%20(2).jpeg';

export function showBrandEntrance() {
  if (sessionStorage.getItem('aegisflowEntranceShown')) return;
  sessionStorage.setItem('aegisflowEntranceShown', 'true');

  const splash = document.createElement('div');
  splash.className = 'brand-splash';
  splash.setAttribute('role', 'status');
  splash.setAttribute('aria-label', 'AegisFlow is starting');
  splash.innerHTML = `
    <div class="brand-splash-scene">
      <svg class="brand-trace" viewBox="0 0 260 230" aria-hidden="true">
        <path class="trace-shield" d="M130 18 207 43v58c0 48-30 84-77 111-47-27-77-63-77-111V43z" />
        <path class="trace-mark" d="m88 147 42-79 42 79M104 117h52" />
        <path class="trace-ribbon" d="M51 128c20 30 48 31 79 8l32-23c18-13 36-15 53-5" />
      </svg>
      <img class="brand-splash-image" src="${LOGO_SRC}" alt="AegisFlow" />
    </div>`;
  document.body.append(splash);

  const finish = () => {
    splash.classList.add('is-leaving');
    window.setTimeout(() => splash.remove(), 500);
  };
  const image = splash.querySelector('img');
  image.addEventListener('error', finish, { once: true });
  image.addEventListener('load', () => window.setTimeout(finish, 1450), { once: true });
  window.setTimeout(finish, 2400);
}
