import { api } from './api.js';
import { initPage } from './layout.js';
import { money, dateTime, showAlert } from './format.js';
const user = await initPage(); if (!user) throw new Error('Authentication required');
document.querySelector('.page-heading p').textContent = user.role === 'admin'
  ? 'Review transactions across all branches and reprint receipts.'
  : 'Review your completed transactions and reprint your receipts.';
document.querySelector('.table-toolbar h2').textContent = user.role === 'admin'
  ? 'Recent transactions · all branches'
  : 'Your recent transactions';
const escapeHtml = (s='') => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rows = document.getElementById('salesRows'); const date = document.getElementById('salesDate');
async function loadSales() {
  rows.innerHTML = '<tr><td colspan="7"><div class="loading"></div></td></tr>';
  try {
    const suffix = date.value ? `?date=${date.value}` : ''; const data = await api(`/sales${suffix}`); const sales = data.sales || [];
    document.getElementById('salesCount').textContent = `${sales.length} ${sales.length === 1 ? 'transaction' : 'transactions'}${date.value ? ` · ${new Date(`${date.value}T12:00:00`).toLocaleDateString('en-KE',{day:'numeric',month:'long',year:'numeric'})}` : ' · latest 100'}`;
    rows.innerHTML = sales.length ? sales.map(s => `<tr><td><a class="sale-id" href="/receipt.html?id=${s.sale_id}">#${s.sale_id}</a></td><td>${escapeHtml(s.attendant)}</td><td><span class="payment-pill"><i class="bi bi-${s.payment_methods?.includes('mpesa') ? 'phone' : 'cash'}"></i>${escapeHtml((s.payment_methods || '').replace('mpesa','M-Pesa').replace('cash','Cash'))}</span></td><td><span class="status-pill ${s.status === 'completed' ? 'status-good' : 'status-muted'}"><span></span>${escapeHtml(s.status)}</span></td><td>${dateTime(s.created_at)}</td><td class="text-end fw-bold">${money(s.total_amount)}</td><td class="text-end"><a class="btn btn-sm btn-soft" href="/receipt.html?id=${s.sale_id}" aria-label="Open receipt for sale ${s.sale_id}"><i class="bi bi-receipt"></i></a></td></tr>`).join('') : '<tr><td colspan="7"><div class="empty-state">No sales found for this date.</div></td></tr>';
  } catch (error) { rows.innerHTML = `<tr><td colspan="7"><div class="empty-state">${escapeHtml(error.message)}</div></td></tr>`; }
}
date.addEventListener('change', loadSales); document.getElementById('clearDate').addEventListener('click', () => { date.value=''; loadSales(); }); loadSales();
