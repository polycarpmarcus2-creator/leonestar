import { api } from './api.js';
import { initPage } from './layout.js';
import { money, dateTime, escapeHtml, showAlert, hideAlert } from './format.js';

const user = await initPage();
if (!user) throw new Error('Authentication required');

const branchSelect = document.getElementById('branchSelect');
const fixedBranch = document.getElementById('fixedBranch');
const shiftPanel = document.getElementById('shiftPanel');
const alertId = 'shiftAlert';
let branches = [];
let activeShift = null;

function branchId() {
  return user.role === 'admin' ? branchSelect.value : user.branchId;
}

function renderNoShift() {
  activeShift = null;
  shiftPanel.innerHTML = `<div class="eyebrow">NO OPEN SHIFT</div><h2 class="h5 section-title mt-1">Start a counter shift</h2><p class="text-muted">Record the cash float in the drawer before processing sales. Every sale you record at this branch will be attached to your shift.</p><form id="openShiftForm" class="row g-3 align-items-end"><div class="col-md-6"><label class="form-label" for="openingCash">Opening cash float</label><input class="form-control" id="openingCash" type="number" min="0" step="0.01" value="0.00" required /></div><div class="col-md-6"><button class="btn btn-primary w-100" type="submit" ${branchId() ? '' : 'disabled'}><i class="bi bi-play-circle me-2"></i>Open shift</button></div></form>`;
  document.getElementById('openShiftForm')?.addEventListener('submit', openShift);
}

function renderOpenShift(shift) {
  activeShift = shift;
  shiftPanel.innerHTML = `<div class="d-flex flex-wrap justify-content-between align-items-start gap-3"><div><div class="eyebrow">SHIFT #${shift.shift_id} · OPEN</div><h2 class="h5 section-title mt-1 mb-1">${escapeHtml(shift.branch_name || branches.find((branch) => Number(branch.branch_id) === Number(shift.branch_id))?.name || 'Counter shift')}</h2><p class="text-muted mb-0">Opened ${dateTime(shift.opened_at)} · ${Number(shift.sales_count) || 0} sale(s) recorded</p></div><a class="btn btn-soft" href="/checkout.html"><i class="bi bi-cart-check me-2"></i>Continue to checkout</a></div><div class="row g-3 mt-2 mb-4"><div class="col-sm-6"><div class="p-3 rounded-3 bg-light"><small class="text-muted d-block">Opening float</small><strong>${money(shift.opening_cash)}</strong></div></div><div class="col-sm-6"><div class="p-3 rounded-3 bg-light"><small class="text-muted d-block">Cash-up</small><strong>Count required at close</strong></div></div></div><hr><h3 class="h6 section-title">Blind cash-up</h3><p class="small text-muted">Count the drawer and check M-Pesa before submitting. Expected totals and any variance are shown after the shift closes.</p><form id="closeShiftForm" class="row g-3"><div class="col-md-6"><label class="form-label" for="declaredCash">Counted cash (including opening float)</label><input class="form-control" id="declaredCash" type="number" min="0" step="0.01" placeholder="Enter counted cash" required></div><div class="col-md-6"><label class="form-label" for="declaredMpesa">M-Pesa received</label><input class="form-control" id="declaredMpesa" type="number" min="0" step="0.01" placeholder="Enter M-Pesa total" required></div><div class="col-12"><label class="form-label" for="closingNote">Closing note (optional)</label><textarea class="form-control" id="closingNote" rows="2" maxlength="1000" placeholder="Explain any variance"></textarea></div><div class="col-12"><button class="btn btn-danger" type="submit"><i class="bi bi-lock me-2"></i>Close shift</button></div></form>`;
  document.getElementById('closeShiftForm')?.addEventListener('submit', closeShift);
}

function renderClosedShift(shift) {
  activeShift = null;
  const variance = (value) => Number(value) === 0 ? 'text-success' : 'text-danger';
  shiftPanel.innerHTML = `<div class="eyebrow">SHIFT #${shift.shift_id} · CLOSED</div><h2 class="h5 section-title mt-1">Cash-up complete</h2><p class="text-muted">Closed ${dateTime(shift.closed_at)} · ${Number(shift.sales_count) || 0} sale(s)</p><div class="table-responsive"><table class="table align-middle"><thead><tr><th>Method</th><th>Expected</th><th>Counted</th><th>Variance</th></tr></thead><tbody><tr><td>Cash (includes opening float)</td><td>${money(shift.expected_cash)}</td><td>${money(shift.declared_cash)}</td><td class="${variance(shift.variance_cash)} fw-bold">${money(shift.variance_cash)}</td></tr><tr><td>M-Pesa</td><td>${money(shift.expected_mpesa)}</td><td>${money(shift.declared_mpesa)}</td><td class="${variance(shift.variance_mpesa)} fw-bold">${money(shift.variance_mpesa)}</td></tr></tbody></table></div>${shift.closing_note ? `<p class="small text-muted">Note: ${escapeHtml(shift.closing_note)}</p>` : ''}<button class="btn btn-primary" id="newShift"><i class="bi bi-play-circle me-2"></i>Open another shift</button>`;
  document.getElementById('newShift')?.addEventListener('click', renderNoShift);
}

async function refreshShift() {
  hideAlert(alertId);
  if (!branchId()) { renderNoShift(); return; }
  shiftPanel.innerHTML = '<div class="loading" style="height:120px;border-radius:.8rem"></div>';
  try {
    const params = user.role === 'admin' ? `?branchId=${encodeURIComponent(branchId())}` : '';
    const result = await api(`/shifts/current${params}`);
    if (result.shift) renderOpenShift({ ...result.shift, branch_name: branches.find((branch) => Number(branch.branch_id) === Number(branchId()))?.name });
    else renderNoShift();
  } catch (error) {
    shiftPanel.innerHTML = '';
    showAlert(alertId, error.message);
  }
}

async function openShift(event) {
  event.preventDefault();
  hideAlert(alertId);
  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const body = { openingCash: document.getElementById('openingCash').value };
    if (user.role === 'admin') body.branchId = branchId();
    const result = await api('/shifts', { method: 'POST', body });
    showAlert(alertId, `Shift #${result.shift.shift_id} opened.`, 'success');
    await refreshShift();
  } catch (error) {
    showAlert(alertId, error.message);
    button.disabled = false;
  }
}

async function closeShift(event) {
  event.preventDefault();
  if (!activeShift) return;
  hideAlert(alertId);
  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await api(`/shifts/${activeShift.shift_id}/close`, {
      method: 'POST',
      body: {
        declaredCash: document.getElementById('declaredCash').value,
        declaredMpesa: document.getElementById('declaredMpesa').value,
        closingNote: document.getElementById('closingNote').value.trim(),
      },
    });
    renderClosedShift(result.shift);
  } catch (error) {
    showAlert(alertId, error.message);
    button.disabled = false;
  }
}

try {
  const result = await api('/branches');
  branches = result.branches || [];
  if (user.role === 'admin') {
    branchSelect.innerHTML = '<option value="">Choose a branch</option>' + branches.map((branch) => `<option value="${branch.branch_id}">${escapeHtml(branch.name)}</option>`).join('');
    branchSelect.addEventListener('change', refreshShift);
  } else {
    branchSelect.classList.add('d-none');
    branchSelect.previousElementSibling.classList.add('d-none');
    fixedBranch.classList.remove('d-none');
    fixedBranch.innerHTML = `<i class="bi bi-geo-alt"></i><span><small>YOUR BRANCH</small><strong>${escapeHtml(branches[0]?.name || 'Assigned branch')}</strong></span>`;
  }
  await refreshShift();
} catch (error) {
  showAlert(alertId, error.message);
}
