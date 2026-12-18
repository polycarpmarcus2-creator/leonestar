import { api } from './api.js';
import { initPage } from './layout.js';
import { money, showAlert, hideAlert } from './format.js';

const user = await initPage();
if (!user) throw new Error('Authentication required');
const state = { services: [], jobs: [], branches: [], items: new Map(), selectedJobs: new Set(), shift: null };
const byId = (id) => document.getElementById(id);
let activeCategory = 'all';

try {
  const [serviceData, jobData, branchData] = await Promise.all([
    api('/services'), api('/print-jobs?status=unbilled'), api('/branches'),
  ]);
  state.services = serviceData.services || [];
  state.jobs = jobData.jobs || [];
  state.branches = branchData.branches || [];
  if (user.role === 'admin') {
    byId('branchSelect').innerHTML = '<option value="">Choose a branch</option>' + state.branches.map((b) => `<option value="${b.branch_id}">${escapeHtml(b.name)}</option>`).join('');
    byId('branchSelect').addEventListener('change', refreshShiftStatus);
  } else {
    byId('branchWrap').innerHTML = `<div class="branch-chip"><i class="bi bi-geo-alt"></i><span><small>YOUR BRANCH</small><strong>${escapeHtml(state.branches[0]?.name || 'Assigned branch')}</strong></span></div>`;
  }
  renderServices(); renderJobs(); addPaymentRow(); renderCart();
  await refreshShiftStatus();
} catch (error) { showAlert('checkoutAlert', error.message); }

async function refreshShiftStatus() {
  const status = byId('shiftStatus');
  const completeButton = byId('completeSale');
  state.shift = null;
  completeButton.disabled = true;
  const branchId = user.role === 'admin' ? byId('branchSelect').value : user.branchId;
  if (!branchId) {
    status.innerHTML = '<span class="text-muted">Choose a branch, then open a shift before recording sales. <a href="/shift.html">Manage shifts</a></span>';
    return;
  }
  status.textContent = 'Checking for an open shift…';
  try {
    const query = user.role === 'admin' ? `?branchId=${encodeURIComponent(branchId)}` : '';
    const result = await api(`/shifts/current${query}`);
    state.shift = result.shift;
    completeButton.disabled = !state.shift;
    status.innerHTML = state.shift
      ? `<span class="text-success"><i class="bi bi-check-circle me-1"></i>Shift #${state.shift.shift_id} is open · ${Number(state.shift.sales_count) || 0} sale(s). <a href="/shift.html">View cash-up</a></span>`
      : '<span class="text-warning-emphasis"><i class="bi bi-exclamation-circle me-1"></i>No open shift at this branch. <a href="/shift.html">Open a shift</a> before checkout.</span>';
  } catch (error) {
    status.innerHTML = `<span class="text-danger">Could not load shift status: ${escapeHtml(error.message)}. <a href="/shift.html">Manage shifts</a></span>`;
  }
}

function escapeHtml(value = '') { return String(value).replace(/[&<>"']/g, (ch) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[ch])); }
function price(value) { return Number(value) || 0; }
function serviceIcon(service) {
  const label = `${service.name} ${service.category}`.toLowerCase();
  if (label.includes('print') || label.includes('copy')) return 'printer';
  if (label.includes('scan')) return 'file-earmark-scan';
  if (label.includes('internet') || label.includes('browse')) return 'globe2';
  if (label.includes('photo')) return 'camera';
  if (label.includes('laminat')) return 'layers';
  return 'file-earmark-text';
}
function renderServices() {
  const host = byId('serviceList');
  const categories = [...new Set(state.services.map((service) => String(service.category || 'Other')))].sort((a, b) => a.localeCompare(b));
  const categoryHost = byId('serviceCategories');
  categoryHost.innerHTML = `<button class="category-chip${activeCategory === 'all' ? ' active' : ''}" type="button" data-category="all">All services <span>${state.services.length}</span></button>` + categories.map((category) => {
    const count = state.services.filter((service) => String(service.category || 'Other') === category).length;
    return `<button class="category-chip${activeCategory === category ? ' active' : ''}" type="button" data-category="${escapeHtml(category)}">${escapeHtml(category)} <span>${count}</span></button>`;
  }).join('');
  categoryHost.querySelectorAll('[data-category]').forEach((button) => button.addEventListener('click', () => {
    activeCategory = button.dataset.category;
    renderServices();
  }));
  if (!state.services.length) {
    byId('serviceCount').textContent = '0 services';
    host.innerHTML = '<div class="empty-state">No active services are available.</div>';
    return;
  }
  const query = byId('serviceSearch').value.trim().toLowerCase();
  const filtered = state.services.filter((service) => {
    const category = String(service.category || 'Other');
    const matchesCategory = activeCategory === 'all' || activeCategory === category;
    const matchesSearch = !query || `${service.name} ${category}`.toLowerCase().includes(query);
    return matchesCategory && matchesSearch;
  });
  byId('serviceCount').textContent = `${filtered.length} of ${state.services.length} services`;
  if (!filtered.length) {
    host.innerHTML = '<div class="empty-state catalog-empty"><i class="bi bi-search"></i><strong>No matching services</strong><span>Try another search or category.</span></div>';
    return;
  }
  host.innerHTML = filtered.map((service) => `<button class="service-option" type="button" data-service="${service.service_id}"><span class="service-glyph"><i class="bi bi-${serviceIcon(service)}"></i></span><span class="service-copy"><small>${escapeHtml(service.category || 'Other')}</small><strong>${escapeHtml(service.name)}</strong><span class="service-unit">Priced per unit</span></span><span class="service-action"><strong>${money(service.unit_price)}</strong><small>Add <i class="bi bi-plus-lg"></i></small></span></button>`).join('');
  host.querySelectorAll('[data-service]').forEach((button) => button.addEventListener('click', () => {
    const id = Number(button.dataset.service); const service = state.services.find((item) => item.service_id === id);
    const current = state.items.get(id); state.items.set(id, { service, quantity: (current?.quantity || 0) + 1 }); renderCart();
  }));
}
byId('serviceSearch').addEventListener('input', renderServices);
function renderJobs() {
  const host = byId('jobList');
  if (!state.jobs.length) { host.innerHTML = '<div class="empty-state compact"><span class="empty-icon"><i class="bi bi-inbox"></i></span><strong>Queue is clear</strong><span>No unbilled print jobs right now.</span></div>'; return; }
  host.innerHTML = state.jobs.map((job) => `<label class="job-row"><input class="form-check-input" type="checkbox" value="${job.job_id}" ${state.selectedJobs.has(job.job_id) ? 'checked' : ''}><span class="job-info"><strong>${escapeHtml(job.document_name || 'Untitled document')}</strong><small>${escapeHtml(job.printer_name)} · ${job.page_count} pages${Number(job.copies) > 1 ? ` × ${job.copies} copies` : ''} · ${new Date(job.printed_at || job.detected_at).toLocaleTimeString('en-KE',{hour:'2-digit',minute:'2-digit'})}</small></span><strong class="job-amount">${money(job.amount)}</strong></label>`).join('');
  host.querySelectorAll('input').forEach((input) => input.addEventListener('change', () => { const id = Number(input.value); input.checked ? state.selectedJobs.add(id) : state.selectedJobs.delete(id); renderCart(); }));
}
function renderCart() {
  const lines = [...state.items.entries()].map(([id, row]) => `<div class="cart-line"><span><strong>${escapeHtml(row.service.name)}</strong><small>${row.quantity} × ${money(row.service.unit_price)}</small></span><strong>${money(row.quantity * price(row.service.unit_price))}</strong><button class="icon-button" type="button" aria-label="Remove ${escapeHtml(row.service.name)}" data-remove-service="${id}"><i class="bi bi-x"></i></button></div>`);
  const jobs = state.jobs.filter((job) => state.selectedJobs.has(job.job_id)).map((job) => `<div class="cart-line"><span><strong>${escapeHtml(job.document_name || 'Print job')}</strong><small>${job.page_count} pages${Number(job.copies) > 1 ? ` × ${job.copies} copies` : ''} · ${escapeHtml(job.printer_name)}</small></span><strong>${money(job.amount)}</strong><button class="icon-button" type="button" aria-label="Remove print job" data-remove-job="${job.job_id}"><i class="bi bi-x"></i></button></div>`);
  byId('cartLines').innerHTML = lines.concat(jobs).join('') || '<div class="empty-state">Your sale items will appear here.</div>';
  byId('cartLines').querySelectorAll('[data-remove-service]').forEach((button) => button.addEventListener('click', () => { state.items.delete(Number(button.dataset.removeService)); renderCart(); }));
  byId('cartLines').querySelectorAll('[data-remove-job]').forEach((button) => button.addEventListener('click', () => { state.selectedJobs.delete(Number(button.dataset.removeJob)); const input = byId('jobList').querySelector(`input[value="${button.dataset.removeJob}"]`); if (input) input.checked = false; renderCart(); }));
  const total = [...state.items.values()].reduce((sum, row) => sum + row.quantity * price(row.service.unit_price), 0) + state.jobs.filter((job) => state.selectedJobs.has(job.job_id)).reduce((sum, job) => sum + price(job.amount), 0);
  byId('saleTotal').textContent = money(total); document.querySelectorAll('.payment-amount').forEach((input, index) => { if (index === 0 && document.activeElement !== input) input.value = total ? total.toFixed(2) : ''; });
}
function addPaymentRow() {
  const wrap = document.createElement('div'); wrap.className = 'payment-row-input';
  wrap.innerHTML = `<select class="form-select payment-method" aria-label="Payment method"><option value="cash">Cash</option><option value="mpesa">M-Pesa</option></select><input class="form-control payment-amount" type="number" min="0.01" step="0.01" placeholder="Amount" aria-label="Payment amount"><input class="form-control mpesa-code d-none" type="text" maxlength="10" placeholder="M-Pesa code" aria-label="M-Pesa code"><button class="icon-button remove-payment" type="button" aria-label="Remove payment"><i class="bi bi-x"></i></button>`;
  byId('payments').append(wrap);
  wrap.querySelector('.payment-method').addEventListener('change', (event) => wrap.querySelector('.mpesa-code').classList.toggle('d-none', event.target.value !== 'mpesa'));
  wrap.querySelector('.remove-payment').addEventListener('click', () => { if (byId('payments').children.length > 1) wrap.remove(); });
}
byId('addPayment').addEventListener('click', addPaymentRow);
byId('refreshJobs').addEventListener('click', async () => { const button = byId('refreshJobs'); button.disabled = true; try { const data = await api('/print-jobs?status=unbilled'); state.jobs = data.jobs || []; state.selectedJobs.clear(); renderJobs(); renderCart(); } catch (error) { showAlert('checkoutAlert', error.message); } finally { button.disabled = false; } });
async function refreshUnbilled(){try{const data=await api('/print-jobs?status=unbilled');const jobs=data.jobs||[];const previous=new Set(state.jobs.map(job=>Number(job.job_id)));const added=jobs.filter(job=>!previous.has(Number(job.job_id)));const liveIds=new Set(jobs.map(job=>Number(job.job_id)));for(const id of state.selectedJobs)if(!liveIds.has(Number(id)))state.selectedJobs.delete(id);state.jobs=jobs;renderJobs();renderCart();if(added.length)showAlert('checkoutAlert',`${added.length} new unbilled print job${added.length===1?'':'s'} detected. Review and add them to this sale.`,'warning')}catch(error){}}
window.setInterval(refreshUnbilled,10000);
byId('completeSale').addEventListener('click', async () => {
  hideAlert('checkoutAlert');
  if (!state.shift) { showAlert('checkoutAlert', 'Open a shift for this branch before recording a sale.'); return; }
  const button = byId('completeSale'); const payments = [...byId('payments').children].map((row) => ({ method: row.querySelector('.payment-method').value, amount: row.querySelector('.payment-amount').value, mpesaCode: row.querySelector('.mpesa-code').value.trim().toUpperCase() }));
  const body = { items: [...state.items.entries()].map(([serviceId, item]) => ({ serviceId, quantity: item.quantity })), printJobIds: [...state.selectedJobs], payments };
  if (user.role === 'admin') body.branchId = byId('branchSelect').value;
  button.disabled = true; button.innerHTML = '<span class="spinner-border spinner-border-sm me-2"></span>Completing sale…';
  try {
    const data = await api('/sales', { method: 'POST', body });
    const saleId = data.sale?.sale_id;
    showAlert('checkoutAlert', `Sale #${saleId} completed. Opening receipt…`, 'success');
    location.href = `/receipt.html?id=${saleId}&autoPrint=1`;
  } catch (error) { showAlert('checkoutAlert', error.message); button.disabled = !state.shift; button.innerHTML = '<i class="bi bi-check2-circle me-2"></i>Complete sale'; }
});
