import { api, API_BASE, getToken } from './api.js';
import { initPage } from './layout.js';
import { money, showAlert } from './format.js';

const user = await initPage();
if (!user) throw new Error('Authentication required');
const $ = (id) => document.getElementById(id);
let printers = [];
let devices = [];
let branches = [];
let quotedDispatch = null;

try {
  const [printerData, deviceData, branchData] = await Promise.all([
    api('/printers'), api('/devices'), api('/branches'),
  ]);
  printers = printerData.printers || [];
  devices = deviceData.devices || [];
  branches = branchData.branches || [];
  if (user.role === 'admin') {
    $('branchSelect').innerHTML = '<option value="">Choose branch</option>' +
      branches.map((branch) => `<option value="${branch.branch_id}">${escapeHtml(branch.name)}</option>`).join('');
    $('branchSelect').addEventListener('change', () => { quotedDispatch = null; renderPools(); updateQuote(); });
  } else {
    $('branchWrap').innerHTML = `<div class="branch-chip"><i class="bi bi-geo-alt"></i><span><small>YOUR BRANCH</small><strong>${escapeHtml(branches[0]?.name || 'Assigned branch')}</strong></span></div>`;
  }
  renderPools();
} catch (error) {
  showAlert('printAlert', error.message);
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function branchId() {
  return user.role === 'admin' ? Number($('branchSelect').value) : user.branchId;
}

function poolRows(type) {
  const branch = branchId();
  return printers.filter((printer) => printer.printer_type === type && printer.is_active !== false &&
    (!branch || Number(printer.branch_id) === Number(branch)));
}

function poolState(rows) {
  const states = rows.map((printer) => {
    const name = (printer.windows_printer_name || printer.name).toLowerCase();
    const device = devices.find((item) => item.device_kind === 'printer' && item.device_name.toLowerCase() === name);
    return device?.is_online === true ? 'online' : device?.is_online === false ? 'offline' : 'unknown';
  });
  if (states.includes('online')) return 'online';
  if (states.length && states.every((state) => state === 'offline')) return 'offline';
  return 'unknown';
}

function renderPools() {
  const select = $('printerTypeSelect');
  const previous = select.value;
  const options = ['bw', 'color'].map((type) => {
    const rows = poolRows(type);
    if (!rows.length) return '';
    const state = poolState(rows);
    const rate = rows[0].unit_price;
    const label = type === 'bw' ? 'Black & white' : 'Colour';
    return `<option value="${type}" data-state="${state}" data-rate="${rate}">${label} · ${rows.length} queue${rows.length === 1 ? '' : 's'} · ${money(rate)}/page · ${state}</option>`;
  }).join('');
  select.innerHTML = `<option value="">Choose print type</option>${options}`;
  if ([...select.options].some((option) => option.value === previous)) select.value = previous;
  select.onchange = () => {
    quotedDispatch = null;
    $('printSubmit').innerHTML = '<i class="bi bi-calculator me-2"></i>Calculate price';
    showPoolStatus();
    updateQuote();
  };
  showPoolStatus();
}

function showPoolStatus() {
  const option = $('printerTypeSelect').selectedOptions[0];
  const state = option?.dataset.state || 'unknown';
  const type = $('printerTypeSelect').value;
  const count = type ? poolRows(type).length : 0;
  $('printerStatus').innerHTML = `<span class="printer-status-dot ${state}"></span>${count ? `${count} matching queue${count === 1 ? '' : 's'} in the pool; the counter agent chooses the least-loaded physical printer.` : 'Select a print type for automatic printer routing.'}`;
}

function updateQuote() {
  if (!quotedDispatch) $('printSubmit').innerHTML = '<i class="bi bi-calculator me-2"></i>Calculate price';
  const option = $('printerTypeSelect').selectedOptions[0];
  const file = $('documentFile').files[0];
  const box = $('printQuote');
  if (!option?.value || !file) {
    box.classList.remove('is-ready');
    box.innerHTML = '<i class="bi bi-file-earmark-arrow-up"></i><span>Select a print type and file to calculate the charge.</span>';
    return;
  }
  box.classList.add('is-ready');
  box.innerHTML = `<span>${escapeHtml(file.name)} · ${$('pageRange').value || 'all pages'} · ${$('copies').value || 1} copy/copies</span><span class="small">Rate ${money(option.dataset.rate)} per page; exact quote calculated from the file</span>`;
}

for (const id of ['documentFile', 'pageRange', 'copies']) {
  $(id).addEventListener('input', () => {
    quotedDispatch = null;
    $('printSubmit').innerHTML = '<i class="bi bi-calculator me-2"></i>Calculate price';
    updateQuote();
  });
}

$('printSubmit').addEventListener('click', async () => {
  const file = $('documentFile').files[0];
  const option = $('printerTypeSelect').selectedOptions[0];
  const button = $('printSubmit');
  if (!file || !option?.value) { showAlert('printAlert', 'Choose a print type and document first.'); return; }
  if (option.dataset.state === 'offline') { showAlert('printAlert', 'All printers in this pool are offline. Check the counter agent and printer queues.'); return; }
  button.disabled = true;
  try {
    if (!quotedDispatch) {
      const headers = {
        'Content-Type': file.type,
        Authorization: `Bearer ${getToken()}`,
        'x-printer-type': option.value,
        'x-branch-id': String(branchId()),
        'x-copies': $('copies').value || '1',
        'x-page-range': $('pageRange').value.trim(),
        'x-file-name': encodeURIComponent(file.name),
      };
      const response = await fetch(`${API_BASE}/api/print-jobs/dispatch`, { method: 'POST', headers, body: file });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || `Request failed (${response.status})`);
      quotedDispatch = data.dispatch.dispatch_id;
      $('printQuote').innerHTML = `<span>${data.quote.pages} billable page(s) × ${data.quote.copies} copy/copies</span><span class="small">${money(data.quote.unitPrice)} per page · auto-routed within the ${option.value === 'bw' ? 'B&W' : 'colour'} pool</span><strong>${money(data.quote.totalAmount)}</strong>`;
      button.innerHTML = '<i class="bi bi-printer me-2"></i>Confirm and print';
    } else {
      const result = await api(`/print-jobs/dispatch/${quotedDispatch}/queue`, { method: 'POST', body: { branchId: branchId() } });
      $('printQueueStatus').textContent = `Queued #${result.dispatch.dispatch_id}. The counter agent will select the least-loaded matching printer.`;
      showAlert('printAlert', 'Print job queued.','success');
      quotedDispatch = null;
      $('documentFile').value = '';
      $('pageRange').value = '';
      $('copies').value = '1';
      updateQuote();
    }
  } catch (error) {
    showAlert('printAlert', error.message);
  } finally {
    button.disabled = false;
  }
});

window.setInterval(async () => {
  try {
    devices = (await api('/devices')).devices || [];
    renderPools();
  } catch {}
}, 10000);
