import { api, API_BASE, getToken } from './api.js';
import { initPage } from './layout.js';
import { money, showAlert, hideAlert } from './format.js';

const user = await initPage();
if (!user) throw new Error('Authentication required');
const $ = (id) => document.getElementById(id);
const savedBranchKey = 'aegisflow_print_branch';
let printers = [];
let devices = [];
let branches = [];
let selectedType = '';
let quotedDispatch = null;
let sending = false;
let previewUrl = '';

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function branchId() {
  return user.role === 'admin' ? Number($('branchSelect').value) : Number(user.branchId);
}

function branchPrinters(type) {
  const branch = branchId();
  return printers.filter((printer) => printer.printer_type === type && printer.is_active !== false &&
    (!branch || Number(printer.branch_id) === branch));
}

function queueHealth(rows) {
  const queueStates = rows.map((printer) => {
    const name = String(printer.windows_printer_name || printer.name || '').toLowerCase();
    const device = devices.find((item) => item.device_kind === 'printer' && String(item.device_name).toLowerCase() === name);
    return device?.is_online === true ? 'online' : device?.is_online === false ? 'offline' : 'unknown';
  });
  return {
    online: queueStates.filter((state) => state === 'online').length,
    offline: queueStates.filter((state) => state === 'offline').length,
    unknown: queueStates.filter((state) => state === 'unknown').length,
    total: rows.length,
  };
}

function renderPools() {
  const cards = $('printerPoolCards');
  const types = [
    { id: 'bw', title: 'Black & White', icon: 'bi-printer', tone: 'bw' },
    { id: 'color', title: 'Colour', icon: 'bi-palette', tone: 'color' },
  ];
  const poolData = types.map((type) => ({ ...type, rows: branchPrinters(type.id) })).filter((type) => type.rows.length);
  if (!poolData.length) {
    cards.innerHTML = '<div class="pool-empty"><i class="bi bi-printer"></i><span>No print services are set up for this branch yet.</span></div>';
    selectedType = '';
    showPoolStatus();
    updateQuote();
    return;
  }
  if (!poolData.some((item) => item.id === selectedType)) selectedType = poolData[0].id;
  cards.innerHTML = poolData.map((pool) => {
    const health = queueHealth(pool.rows);
    const rate = Number(pool.rows[0].unit_price || 0);
    const status = health.online
      ? `<span class="pool-online"><i class="bi bi-circle-fill"></i>${health.online} online</span>`
      : health.offline === health.total
        ? '<span class="pool-offline"><i class="bi bi-circle-fill"></i>Offline</span>'
        : '<span class="pool-unknown"><i class="bi bi-circle-fill"></i>Checking status</span>';
    return `<button type="button" class="printer-pool-option ${pool.tone}${selectedType === pool.id ? ' selected' : ''}" role="radio" aria-checked="${selectedType === pool.id}" data-printer-type="${pool.id}" ${health.total && health.offline === health.total ? 'aria-disabled="true"' : ''}>
      <span class="pool-icon"><i class="bi ${pool.icon}"></i></span>
      <span class="pool-label"><strong>${pool.title}</strong><small>${money(rate)} / page</small></span>
      ${status}<i class="bi bi-check-circle-fill pool-check"></i>
    </button>`;
  }).join('');
  cards.querySelectorAll('[data-printer-type]').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.getAttribute('aria-disabled') === 'true') return;
      selectedType = button.dataset.printerType;
      quotedDispatch = null;
      setActionState('calculate');
      renderPools();
      updateQuote();
      hideAlert('printAlert');
    });
  });
  showPoolStatus();
}

function showPoolStatus() {
  const rows = selectedType ? branchPrinters(selectedType) : [];
  const health = queueHealth(rows);
  const label = selectedType === 'bw' ? 'Black & White' : 'Colour';
  const note = $('printerStatus');
  if (!selectedType) {
    note.innerHTML = '<i class="bi bi-info-circle"></i><span>Choose a print option above.</span>';
    return;
  }
  if (health.online > 0) note.innerHTML = `<i class="bi bi-check-circle"></i><span>${label} printing is available · ${health.online} printer${health.online === 1 ? '' : 's'} online.</span>`;
  else if (health.offline === health.total && health.total) note.innerHTML = '<i class="bi bi-exclamation-circle"></i><span>These printers appear offline. Check the counter PC and tap Retry connection.</span><button type="button" class="inline-retry" id="retryDevices">Retry connection</button>';
  else note.innerHTML = `<i class="bi bi-arrow-repeat"></i><span>Checking ${label.toLowerCase()} printer status…</span>`;
  $('retryDevices')?.addEventListener('click', refreshDevices);
}

function setActionState(state) {
  const button = $('printSubmit');
  if (state === 'pay') button.innerHTML = '<i class="bi bi-shield-check me-2"></i>Record payment & print';
  else if (state === 'working') button.innerHTML = '<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Working…';
  else {
    button.innerHTML = '<i class="bi bi-calculator me-2"></i>Calculate price';
    $('paymentPanel').classList.add('d-none');
  }
}

function updatePaymentFields() {
  const isMpesa = $('paymentMethod').value === 'mpesa';
  $('paymentAmountLabel').textContent = isMpesa ? 'Amount received' : 'Cash received';
  $('mpesaCodeWrap').classList.toggle('d-none', !isMpesa);
  $('changeDue').classList.toggle('d-none', isMpesa);
  $('paymentHelp').textContent = isMpesa
    ? 'Daraja STK prompts are not connected yet. Confirm payment on the customer’s phone, then enter the M-Pesa code.'
    : 'Enter the cash received. The sale total will be recorded and any change shown here.';
  if (isMpesa && quotedTotal) $('paymentAmount').value = quotedTotal.toFixed(2);
  updateChangeDue();
}

let quotedTotal = 0;

function updateChangeDue() {
  const total = quotedTotal;
  const received = Number($('paymentAmount').value);
  const change = Number.isFinite(received) ? Math.max(0, received - total) : 0;
  $('changeDue').textContent = change > 0 ? `Change due: ${money(change)}` : `Amount due: ${money(total)}`;
}

function updateQuote() {
  const file = $('documentFile').files[0];
  const box = $('printQuote');
  if (!selectedType || !file) {
    box.classList.remove('is-ready');
    box.innerHTML = '<i class="bi bi-file-earmark-arrow-up"></i><span>Choose a print type and file to see the price.</span>';
    $('printSubmit').disabled = false;
    setActionState('calculate');
    return;
  }
  if (quotedDispatch) return;
  const type = selectedType === 'bw' ? 'Black & White' : 'Colour';
  box.classList.remove('is-ready');
  box.innerHTML = `<span class="quote-file"><i class="bi bi-file-earmark-text"></i>${escapeHtml(file.name)}</span><span class="quote-details">${type} · ${$('paperSize').value} · ${$('pageRange').value.trim() || 'All pages'} · ${$('copies').value || 1} copy/copies</span><small>Exact page count and total appear after calculation.</small>`;
  $('printSubmit').disabled = false;
  setActionState('calculate');
}

function clearFilePreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
  $('filePreview').classList.add('d-none');
  $('filePreview').innerHTML = '';
}

function renderFilePreview(file) {
  clearFilePreview();
  if (!file) return;
  previewUrl = URL.createObjectURL(file);
  const isPdf = file.type === 'application/pdf';
  const previewContent = isPdf
    ? `<iframe class="file-preview-frame" src="${previewUrl}#toolbar=0&navpanes=0&view=FitH" title="Preview of ${escapeHtml(file.name)}"></iframe>`
    : `<div class="file-preview-image-wrap"><img class="file-preview-image" src="${previewUrl}" alt="Preview of ${escapeHtml(file.name)}" /></div>`;
  $('filePreview').innerHTML = `<div class="file-preview-heading"><span><i class="bi bi-eye me-1"></i>Print preview</span><button type="button" id="removePreviewFile" aria-label="Remove selected file"><i class="bi bi-x-lg"></i></button></div>${previewContent}<div class="file-preview-caption"><strong>${escapeHtml(file.name)}</strong><span>${isPdf ? 'PDF preview · first page shown initially' : 'Image preview · fitted to the preview area'} · ${(file.size / 1024 / 1024).toFixed(2)} MB</span></div>`;
  $('filePreview').classList.remove('d-none');
  $('removePreviewFile').addEventListener('click', () => {
    $('documentFile').value = '';
    clearFilePreview();
    quotedDispatch = null;
    $('printQueueStatus').textContent = '';
    updateQuote();
  });
}

function actionableError(error) {
  const status = error.status;
  let message = error.message;
  if (error.name === 'TypeError' || /failed to fetch|networkerror/i.test(message || '')) {
    message = 'Can’t reach the print server. Check the internet connection and try again.';
  } else if (status === 500) {
    message = quotedDispatch
      ? 'The server could not queue this print job. Check Render logs and the print database setup, then retry.'
      : 'The server could not create the price quote. Check the print database migration and Render logs, then retry.';
  } else if (status === 401 || status === 403) {
    message = 'Your sign-in may have expired. Sign in again, then retry.';
  } else if (status === 503) {
    message = 'The counter print agent is unavailable. Start the agent on the counter PC, then retry.';
  } else if (!message) {
    message = 'The price could not be calculated. Check the file and print options, then retry.';
  }
  $('printQueueStatus').innerHTML = `<div class="print-error"><span><i class="bi bi-exclamation-circle-fill"></i>${escapeHtml(message)}</span><button id="retryPrint" type="button" class="btn btn-sm btn-outline-secondary"><i class="bi bi-arrow-clockwise me-1"></i>Retry</button></div>`;
  $('retryPrint').addEventListener('click', submitPrint);
}

async function submitPrint() {
  if (sending) return;
  const file = $('documentFile').files[0];
  const rows = branchPrinters(selectedType);
  if (!file || !selectedType) {
    showAlert('printAlert', 'Choose a print type and document first.');
    return;
  }
  const health = queueHealth(rows);
  if (rows.length && health.offline === rows.length) {
    actionableError(Object.assign(new Error('Printer agent offline'), { status: 503 }));
    return;
  }
  sending = true;
  const button = $('printSubmit');
  button.disabled = true;
  setActionState('working');
  $('printQueueStatus').textContent = '';
  hideAlert('printAlert');
  try {
    if (!quotedDispatch) {
      const headers = {
        'Content-Type': file.type,
        Authorization: `Bearer ${getToken()}`,
        'x-printer-type': selectedType,
        'x-branch-id': String(branchId()),
        'x-copies': $('copies').value || '1',
        'x-page-range': $('pageRange').value.trim(),
        'x-paper-size': $('paperSize').value,
        'x-file-name': encodeURIComponent(file.name),
      };
      const response = await fetch(`${API_BASE}/api/print-jobs/dispatch`, { method: 'POST', headers, body: file });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Object.assign(new Error(data.message || `Request failed (${response.status})`), { status: response.status });
      quotedDispatch = data.dispatch.dispatch_id;
      quotedTotal = Number(data.quote.totalAmount);
      $('printQuote').classList.add('is-ready');
      $('printQuote').innerHTML = `<span class="quote-file"><i class="bi bi-file-earmark-check"></i>${data.quote.pages} page${data.quote.pages === 1 ? '' : 's'} × ${data.quote.copies} cop${data.quote.copies === 1 ? 'y' : 'ies'}</span><span class="quote-details">${selectedType === 'bw' ? 'Black & White' : 'Colour'} · ${data.quote.paperSize} · ${money(data.quote.unitPrice)} per page</span><strong>${money(data.quote.totalAmount)}</strong>`;
      $('paymentAmount').value = quotedTotal.toFixed(2);
      $('paymentPanel').classList.remove('d-none');
      updatePaymentFields();
      $('printQueueStatus').innerHTML = '<span class="quote-confirm-note"><i class="bi bi-check-circle-fill"></i>Price ready. Confirm payment to record the sale and send this job.</span>';
      setActionState('pay');
    } else {
      const payload = {
        method: $('paymentMethod').value,
        amount: $('paymentAmount').value,
        customerPhone: $('customerPhone').value.trim(),
        mpesaCode: $('mpesaCode').value.trim().toUpperCase(),
      };
      if (user.role === 'admin') payload.branchId = branchId();
      const result = await api(`/print-jobs/dispatch/${quotedDispatch}/pay-and-queue`, { method: 'POST', body: payload });
      $('printQueueStatus').innerHTML = `<span class="quote-confirm-note"><i class="bi bi-check-circle-fill"></i>Sale #${escapeHtml(result.sale.sale_id)} recorded · print job queued.</span>`;
      location.href = `/receipt.html?id=${encodeURIComponent(result.sale.sale_id)}&autoPrint=1&dispatchId=${encodeURIComponent(result.dispatch.dispatch_id)}`;
    }
  } catch (error) {
    actionableError(error);
    setActionState(quotedDispatch ? 'pay' : 'calculate');
  } finally {
    sending = false;
    button.disabled = false;
  }
}

async function refreshDevices() {
  const retry = $('retryDevices');
  if (retry) { retry.disabled = true; retry.textContent = 'Checking…'; }
  try {
    devices = (await api('/devices')).devices || [];
    renderPools();
  } catch {
    $('printerStatus').innerHTML = '<i class="bi bi-wifi-off"></i><span>Could not refresh printer status. Check the connection and try again.</span><button type="button" class="inline-retry" id="retryDevices">Retry connection</button>';
    $('retryDevices')?.addEventListener('click', refreshDevices);
  }
}

function initBranchSelector() {
  const branchName = (id) => branches.find((branch) => String(branch.branch_id) === String(id))?.name || branches[0]?.name || 'Choose branch';
  if (user.role !== 'admin') {
    $('branchWrap').innerHTML = `<div class="branch-chip"><i class="bi bi-geo-alt-fill"></i><span><small>COUNTER LOCATION</small><strong>${escapeHtml(branchName(user.branchId))}</strong></span></div>`;
    return;
  }
  const saved = localStorage.getItem(savedBranchKey);
  $('branchWrap').innerHTML = `<div class="branch-choice"><span class="branch-badge"><i class="bi bi-geo-alt-fill"></i><span><small>BRANCH</small><strong id="activeBranchName"></strong></span></span><button id="changeBranch" class="change-branch" type="button">Change</button><select class="form-select d-none" id="branchSelect" aria-label="Select branch"></select></div>`;
  const branchSelect = $('branchSelect');
  branchSelect.innerHTML = branches.map((branch) => `<option value="${branch.branch_id}">${escapeHtml(branch.name)}</option>`).join('');
  if (branches.some((branch) => String(branch.branch_id) === saved)) branchSelect.value = saved;
  else if (branches.length) branchSelect.value = String(branches[0].branch_id);
  $('activeBranchName').textContent = branchName(branchSelect.value);
  $('changeBranch').addEventListener('click', () => {
    branchSelect.classList.toggle('d-none');
    if (!branchSelect.classList.contains('d-none')) branchSelect.focus();
  });
  branchSelect.addEventListener('change', () => {
    localStorage.setItem(savedBranchKey, branchSelect.value);
    $('activeBranchName').textContent = branchName(branchSelect.value);
    branchSelect.classList.add('d-none');
    quotedDispatch = null;
    setActionState('calculate');
    renderPools();
    updateQuote();
  });
}

try {
  const [printerData, deviceData, branchData] = await Promise.all([api('/printers'), api('/devices'), api('/branches')]);
  printers = printerData.printers || [];
  devices = deviceData.devices || [];
  branches = branchData.branches || [];
  initBranchSelector();
  renderPools();
  updateQuote();
} catch (error) {
  actionableError(error);
  $('printerPoolCards').innerHTML = '<div class="pool-empty"><i class="bi bi-wifi-off"></i><span>Could not load print options.</span><button id="retryLoad" type="button" class="btn btn-sm btn-outline-secondary mt-2">Retry connection</button></div>';
  $('retryLoad').addEventListener('click', () => location.reload());
}

for (const id of ['pageRange', 'copies', 'paperSize']) {
  $(id).addEventListener(id === 'paperSize' ? 'change' : 'input', () => {
    quotedDispatch = null;
    $('printQueueStatus').textContent = '';
    updateQuote();
  });
}
$('paymentMethod').addEventListener('change', updatePaymentFields);
$('paymentAmount').addEventListener('input', updateChangeDue);
$('documentFile').addEventListener('change', () => {
  quotedDispatch = null;
  $('printQueueStatus').textContent = '';
  renderFilePreview($('documentFile').files[0]);
  updateQuote();
});
$('printSubmit').addEventListener('click', submitPrint);
window.setInterval(refreshDevices, 10000);
