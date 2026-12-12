import { api } from './api.js';
import { initPage } from './layout.js';
import { showAlert, hideAlert, escapeHtml, dateTime } from './format.js';

const me = await initPage({ adminOnly: true });

const rows = document.getElementById('staffRows');
const staffModal = new bootstrap.Modal(document.getElementById('staffModal'));
const resetModal = new bootstrap.Modal(document.getElementById('resetModal'));

const staffForm = document.getElementById('staffForm');
const resetForm = document.getElementById('resetForm');
const roleSelect = document.getElementById('role');
const branchSelect = document.getElementById('branchId');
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

let staffList = [];
let editingId = null;   // null means we are creating
let resettingId = null;



async function loadBranches() {
  const data = await api('/branches');

  branchSelect.innerHTML = data.branches
    .map((branch) => `<option value="${branch.branch_id}">${escapeHtml(branch.name)}</option>`)
    .join('');
}

async function loadStaff() {
  const data = await api('/staff');
  staffList = data.staff;
  renderStaff();
}

function renderStaff() {
  if (staffList.length === 0) {
    rows.innerHTML = '<tr><td colspan="7" class="text-center text-muted py-4">No staff yet.</td></tr>';
    return;
  }

  rows.innerHTML = staffList.map((person) => {
    const isMe = person.user_id === me.id;

    const status = person.is_active
      ? '<span class="badge text-bg-success">Active</span>'
      : '<span class="badge text-bg-secondary">Disabled</span>';

    const roleBadge = person.role === 'admin'
      ? '<span class="badge text-bg-dark">admin</span>'
      : '<span class="badge text-bg-info">attendant</span>';

    const toggle = isMe
      ? ''
      : `<button class="btn btn-sm btn-outline-${person.is_active ? 'danger' : 'success'}"
                 data-action="toggle" data-id="${person.user_id}">
           <i class="bi ${person.is_active ? 'bi-person-x' : 'bi-person-check'}"></i>
           ${person.is_active ? 'Disable' : 'Enable'}
         </button>`;

    return `<tr class="${person.is_active ? '' : 'text-muted'}">
      <td>${escapeHtml(person.full_name)}${isMe ? ' <span class="badge text-bg-light border">you</span>' : ''}</td>
      <td>${escapeHtml(person.username)}</td>
      <td>${roleBadge}</td>
      <td>${person.branch_name ? escapeHtml(person.branch_name) : '<span class="text-muted">All branches</span>'}</td>
      <td>${status}</td>
      <td>${dateTime(person.created_at)}</td>
      <td class="text-end text-nowrap">
        <button class="btn btn-sm btn-outline-primary" data-action="edit" data-id="${person.user_id}">
          <i class="bi bi-pencil"></i> Edit
        </button>
        <button class="btn btn-sm btn-outline-secondary" data-action="reset" data-id="${person.user_id}">
          <i class="bi bi-key"></i> Password
        </button>
        ${toggle}
      </td>
    </tr>`;
  }).join('');
}



function syncBranchVisibility() {
  const isAttendant = roleSelect.value === 'attendant';

  document.getElementById('branchGroup').classList.toggle('d-none', !isAttendant);
  document.getElementById('adminNote').classList.toggle('d-none', isAttendant);
}

roleSelect.addEventListener('change', syncBranchVisibility);

function openCreate() {
  editingId = null;
  staffForm.reset();
  hideAlert('staffAlert');

  document.getElementById('staffModalTitle').textContent = 'Add staff';
  document.getElementById('usernameGroup').classList.remove('d-none');
  document.getElementById('passwordGroup').classList.remove('d-none');
  document.getElementById('username').disabled = false;

  syncBranchVisibility();
  staffModal.show();
}

function openEdit(person) {
  editingId = person.user_id;
  staffForm.reset();
  hideAlert('staffAlert');

  document.getElementById('staffModalTitle').textContent = `Edit ${person.username}`;
  document.getElementById('fullName').value = person.full_name;
  roleSelect.value = person.role;

  if (person.branch_id) {
    branchSelect.value = String(person.branch_id);
  }

  
  document.getElementById('usernameGroup').classList.add('d-none');
  document.getElementById('passwordGroup').classList.add('d-none');

  
  roleSelect.disabled = person.user_id === me.id;

  syncBranchVisibility();
  staffModal.show();
}

document.getElementById('addStaffButton').addEventListener('click', () => {
  roleSelect.disabled = false;
  openCreate();
});

staffForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideAlert('staffAlert');

  const fullName = document.getElementById('fullName').value.trim();
  const role = roleSelect.value;
  const branchId = role === 'attendant' ? Number(branchSelect.value) : null;

  if (!fullName) {
    showAlert('staffAlert', 'Enter the full name.');
    return;
  }

  if (role === 'attendant' && !branchId) {
    showAlert('staffAlert', 'Choose a branch for the attendant.');
    return;
  }

  const saveButton = document.getElementById('staffSave');
  saveButton.disabled = true;

  try {
    if (editingId === null) {
      const username = document.getElementById('username').value.trim();
      const password = document.getElementById('password').value;

      if (!username) {
        showAlert('staffAlert', 'Enter a username.');
        return;
      }

      if (password.length < 8) {
        showAlert('staffAlert', 'The password must be at least 8 characters.');
        return;
      }

      await api('/auth/staff', {
        method: 'POST',
        body: { fullName, username, password, role, branchId },
      });

      showAlert('pageAlert', `Account "${username}" created.`, 'success');
    } else {
      await api(`/staff/${editingId}`, {
        method: 'PATCH',
        body: { fullName, role, branchId },
      });

      showAlert('pageAlert', 'Staff member updated.', 'success');
    }

    staffModal.hide();
    await loadStaff();
  } catch (error) {
    showAlert('staffAlert', error.message);
  } finally {
    saveButton.disabled = false;
  }
});



rows.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');

  if (!button) return;

  const person = staffList.find((item) => item.user_id === Number(button.dataset.id));

  if (!person) return;

  hideAlert('pageAlert');

  if (button.dataset.action === 'edit') {
    openEdit(person);
  }

  if (button.dataset.action === 'reset') {
    resettingId = person.user_id;
    resetForm.reset();
    hideAlert('resetAlert');
    document.getElementById('resetName').textContent = `${person.full_name} (${person.username})`;
    resetModal.show();
  }

  if (button.dataset.action === 'toggle') {
    const turningOff = person.is_active;
    const question = turningOff
      ? `Disable ${person.full_name}? They will be logged out immediately.`
      : `Enable ${person.full_name}?`;

    if (!confirm(question)) return;

    try {
      await api(`/staff/${person.user_id}`, {
        method: 'PATCH',
        body: { isActive: !person.is_active },
      });

      showAlert('pageAlert', `${person.full_name} ${turningOff ? 'disabled' : 'enabled'}.`, 'success');
      await loadStaff();
    } catch (error) {
      showAlert('pageAlert', error.message);
    }
  }
});



resetForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideAlert('resetAlert');

  const newPassword = document.getElementById('resetPassword').value;

  if (newPassword.length < 8) {
    showAlert('resetAlert', 'The password must be at least 8 characters.');
    return;
  }

  try {
    await api(`/staff/${resettingId}/password`, {
      method: 'PATCH',
      body: { newPassword },
    });

    resetModal.hide();
    showAlert('pageAlert', 'Password has been reset. Tell the staff member their new password.', 'success');
  } catch (error) {
    showAlert('resetAlert', error.message);
  }
});



try {
  await loadBranches();
  await loadStaff();
} catch (error) {
  showAlert('pageAlert', error.message);
}
