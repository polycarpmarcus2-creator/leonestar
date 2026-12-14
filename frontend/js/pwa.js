export function registerPwa() {
  if (!('serviceWorker' in navigator)) return;
  if (!window.isSecureContext && location.hostname !== 'localhost') return;
  const register = () => navigator.serviceWorker.register('/sw.js', { scope: '/' })
    .catch((error) => console.warn('AegisFlow offline shell could not be registered:', error));
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}