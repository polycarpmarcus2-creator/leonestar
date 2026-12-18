import { api, getToken, saveUser, logout } from './api.js';
import { showAlert, hideAlert } from './format.js';
import { showBrandEntrance } from './brand.js';
import { registerPwa } from './pwa.js';

const MAIN_LINKS = [
  { href: '/home.html', label: 'Home', icon: 'bi-house' },
  { href: '/shift.html', label: 'Shift & cash-up', icon: 'bi-cash-stack' },
  { href: '/checkout.html', label: 'Checkout', icon: 'bi-cart-check' },
  { href: '/sales.html', label: 'Sales', icon: 'bi-receipt' },
  { href: '/assistant.html', label: 'Assistant', icon: 'bi-stars' },
  { href: '/print.html', label: 'Print', icon: 'bi-printer' },
];

const ADMIN_LINKS = [
  { href: '/admin.html?view=services', label: 'Services', icon: 'bi-tags' },
  { href: '/admin.html?view=printers', label: 'Printers', icon: 'bi-printer' },
  { href: '/admin.html?view=staff', label: 'Staff', icon: 'bi-people' },
  { href: '/admin.html?view=branches', label: 'Branches', icon: 'bi-building' },
  { href: '/admin.html?view=reports', label: 'Reports', icon: 'bi-bar-chart' },
  { href: '/admin.html?view=audit', label: 'Audit log', icon: 'bi-shield-check' },
  { href: '/branding.html', label: 'Branding', icon: 'bi-palette' },
];

function linkHtml(link) {
  const active = location.pathname === link.href ? ' active' : '';

  return `<li class="nav-item">
    <a class="nav-link${active}" href="${link.href}">
      <i class="bi ${link.icon} me-1"></i>${link.label}
    </a>
  </li>`;
}

function buildNavbar(user) {
  const printContext = location.pathname === '/print.html'
    ? `<div class="print-nav-context"><strong>Print a document</strong><a href="/checkout.html"><i class="bi bi-receipt"></i>Checkout</a></div>`
    : '';
  const adminMenu = user.role === 'admin'
    ? `<li class="nav-item dropdown">
         <a class="nav-link dropdown-toggle" href="#" data-bs-toggle="dropdown">
           <i class="bi bi-gear me-1"></i>Admin
         </a>
         <ul class="dropdown-menu">
           ${ADMIN_LINKS.map((link) => `<li>
             <a class="dropdown-item" href="${link.href}">
               <i class="bi ${link.icon} me-2"></i>${link.label}
             </a></li>`).join('')}
         </ul>
       </li>`
    : '';

  return `
  <nav class="navbar navbar-expand-lg navbar-light bg-white">
    <div class="container-fluid">
      <a class="navbar-brand brand-center" href="/home.html" aria-label="AegisFlow home">
        <span class="app-logo-crop"><img src="/assets/icons/aegisflow-192.png" alt="AegisFlow logo" /></span>
      </a>
      ${printContext}
      <button class="navbar-toggler" type="button" data-bs-toggle="collapse" data-bs-target="#mainMenu">
        <span class="navbar-toggler-icon"></span>
      </button>
      <div class="collapse navbar-collapse" id="mainMenu">
        <ul class="navbar-nav me-auto">
          ${MAIN_LINKS.map(linkHtml).join('')}
          ${adminMenu}
        </ul>
        <div class="dropdown">
          <a class="btn btn-outline-primary btn-sm dropdown-toggle user-menu-pill" href="#" data-bs-toggle="dropdown">
            <i class="bi bi-person-circle me-1"></i><span id="navUserName"></span>
            <span class="badge rounded-pill text-bg-light border ms-1" id="navUserRole"></span>
          </a>
          <ul class="dropdown-menu dropdown-menu-end">
            <li>
              <button class="dropdown-item" id="openPassword">
                <i class="bi bi-key me-2"></i>Change password
              </button>
            </li>
            <li><hr class="dropdown-divider" /></li>
            <li>
              <button class="dropdown-item text-danger" id="logoutButton">
                <i class="bi bi-box-arrow-right me-2"></i>Log out
              </button>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </nav>

  <div class="modal fade" id="passwordModal" tabindex="-1">
    <div class="modal-dialog">
      <form class="modal-content" id="passwordForm">
        <div class="modal-header">
          <h5 class="modal-title">Change password</h5>
          <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
        </div>
        <div class="modal-body">
          <div id="passwordAlert" class="alert d-none"></div>
          <div class="mb-3">
            <label class="form-label" for="currentPassword">Current password</label>
            <div class="input-group"><input type="password" class="form-control" id="currentPassword" required /><button type="button" class="btn btn-outline-secondary" data-password-toggle="currentPassword" aria-label="Show password" aria-pressed="false"><i class="bi bi-eye"></i></button></div>
          </div>
          <div class="mb-3">
            <label class="form-label" for="newPassword">New password (at least 8 characters)</label>
            <div class="input-group"><input type="password" class="form-control" id="newPassword" minlength="8" required /><button type="button" class="btn btn-outline-secondary" data-password-toggle="newPassword" aria-label="Show password" aria-pressed="false"><i class="bi bi-eye"></i></button></div>
          </div>
        </div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Cancel</button>
          <button type="submit" class="btn btn-primary">Save</button>
        </div>
      </form>
    </div>
  </div>`;
}

function wireNavbar(user) {
  const displayName = (user.fullName || 'User').trim().toLocaleLowerCase('en-KE')
    .replace(/(^|[\s'-])\p{L}/gu, (letter) => letter.toLocaleUpperCase('en-KE'));
  document.getElementById('navUserName').textContent = displayName;
  const role = user.role || 'staff';
  document.getElementById('navUserRole').textContent = `Role: ${role.charAt(0).toLocaleUpperCase('en-KE')}${role.slice(1)}`;

  document.getElementById('logoutButton').addEventListener('click', logout);
  document.querySelectorAll('[data-password-toggle]').forEach((toggle) => {
    toggle.addEventListener('click', () => {
      const input = document.getElementById(toggle.dataset.passwordToggle);
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      toggle.setAttribute('aria-pressed', String(visible));
      toggle.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
      toggle.innerHTML = '<i class="bi bi-eye' + (visible ? '-slash' : '') + '"></i>';
    });
  });

  const modalElement = document.getElementById('passwordModal');
  const modal = new bootstrap.Modal(modalElement);
  const form = document.getElementById('passwordForm');

  document.getElementById('openPassword').addEventListener('click', () => {
    form.reset();
    hideAlert('passwordAlert');
    modal.show();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert('passwordAlert');

    try {
      await api('/auth/change-password', {
        method: 'POST',
        body: {
          currentPassword: document.getElementById('currentPassword').value,
          newPassword: document.getElementById('newPassword').value,
        },
      });

      showAlert('passwordAlert', 'Password changed.', 'success');
      form.reset();
    } catch (error) {
      showAlert('passwordAlert', error.message);
    }
  });
}


export async function initPage({ adminOnly = false } = {}) {
  showBrandEntrance();
  registerPwa();
  if (!getToken()) {
    location.replace('/login.html');
    return new Promise(() => {});
  }

  let data;

  try {
    data = await api('/auth/me');
  } catch (error) {

    document.body.innerHTML = `<div class="container py-5">
      <div class="alert alert-danger" id="startupError"></div></div>`;
    document.getElementById('startupError').textContent = error.message;
    return new Promise(() => {});
  }

  const user = {
    id: data.user.user_id,
    fullName: data.user.full_name,
    username: data.user.username,
    role: data.user.role,
    branchId: data.user.branch_id,
  };


  saveUser(user);

  if (adminOnly && user.role !== 'admin') {
    location.replace('/home.html');
    return new Promise(() => {});
  }

  document.getElementById('navbar').innerHTML = buildNavbar(user);
  wireNavbar(user);

  return user;
}



