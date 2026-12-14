import { api, getToken, saveSession } from './api.js';
import { showAlert, hideAlert } from './format.js';
import { showBrandEntrance } from './brand.js';
import { registerPwa } from './pwa.js';

showBrandEntrance();
registerPwa();

if (getToken()) {
  location.replace('/home.html');
}

const form = document.getElementById('loginForm');
const button = document.getElementById('loginButton');
document.getElementById('year').textContent = new Date().getFullYear();
document.getElementById('togglePassword').addEventListener('click', (event) => {
  const input = document.getElementById('password');
  const toggle = event.currentTarget;
  const visible = input.type === 'password';
  input.type = visible ? 'text' : 'password';
  toggle.setAttribute('aria-pressed', String(visible));
  toggle.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
  toggle.innerHTML = `<i class="bi bi-eye${visible ? '-slash' : ''}"></i>`;
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideAlert('loginAlert');

  const username = document.getElementById('username').value.trim();
  const password = document.getElementById('password').value;

  if (!username || !password) {
    showAlert('loginAlert', 'Enter your username and password.');
    return;
  }

  button.disabled = true;
  button.innerHTML = '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span><span>Signing in…</span>';

  try {
    const data = await api('/auth/login', {
      method: 'POST',
      body: { username, password },
    });

    saveSession(data.token, data.user);
    location.replace('/home.html');
  } catch (error) {
    showAlert('loginAlert', error.message);
    document.getElementById('password').value = '';
    button.disabled = false;
    button.innerHTML = '<span>Sign in</span><i class="bi bi-arrow-right"></i>';
  }
});

