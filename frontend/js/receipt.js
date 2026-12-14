import { api } from './api.js';
import { initPage } from './layout.js';
import { money, dateTime, showAlert } from './format.js';

const user = await initPage();
if (!user) throw new Error('Authentication required');
const id = new URLSearchParams(location.search).get('id');
const printDispatchId = new URLSearchParams(location.search).get('dispatchId');
const $ = (selector) => document.getElementById(selector);
const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (ch) => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
let activeSaleBranch = null;
let dispatchStatusTimer = null;

function scheduleDispatchStatus() {
  clearTimeout(dispatchStatusTimer);
  dispatchStatusTimer = setTimeout(refreshPrintDispatchStatus, 1800);
}

async function refreshPrintDispatchStatus() {
  if (!printDispatchId) return;
  try {
    const { dispatch } = await api(`/print-jobs/dispatch/${encodeURIComponent(printDispatchId)}/status`);
    const box = $('printDispatchStatus');
    box.classList.remove('d-none');
    if (dispatch.status === 'completed') {
      box.className = 'print-dispatch-status alert alert-success no-print';
      box.textContent = 'Document printed and confirmed.';
      return;
    }
    if (dispatch.status === 'failed') {
      box.className = 'print-dispatch-status alert alert-warning no-print';
      box.innerHTML = `<span>Payment and sale are saved. The document did not print: ${escapeHtml(dispatch.failure_reason || 'Printer error')}.</span> <button type="button" id="retryPaidPrint" class="btn btn-sm btn-outline-success ms-2">Retry print (no new charge)</button>`;
      $('retryPaidPrint').addEventListener('click', async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        button.textContent = 'Retrying…';
        try {
          const body = user.role === 'admin' ? { branchId: activeSaleBranch } : {};
          await api(`/print-jobs/dispatch/${encodeURIComponent(printDispatchId)}/pay-and-queue`, { method: 'POST', body });
          box.className = 'print-dispatch-status alert alert-info no-print';
          box.textContent = 'Print retry queued. The existing sale will not be charged again.';
          scheduleDispatchStatus();
        } catch (error) {
          box.className = 'print-dispatch-status alert alert-warning no-print';
          box.textContent = error.message;
        }
      });
      return;
    }
    box.className = 'print-dispatch-status alert alert-info no-print';
    box.textContent = dispatch.status === 'printing' || dispatch.status === 'submitted'
      ? 'Payment recorded. Sending the document to the printer…'
      : 'Payment recorded. The document is waiting in the printer queue…';
    scheduleDispatchStatus();
  } catch {}
}

if (!id) { showAlert('receiptAlert', 'Receipt number is missing.'); throw new Error('Missing sale id'); }

try {
  const data = await api(`/sales/${encodeURIComponent(id)}/receipt`);
  const sale = data.sale;
  activeSaleBranch = sale.branch_id;
  const lines = data.items || [];
  const payments = data.payments || [];
  document.title = `Receipt #${sale.sale_id} · AegisFlow`;
  $('receiptSubtitle').textContent = `Sale #${sale.sale_id} · ${dateTime(sale.created_at)}`;
  $('receiptContent').innerHTML = `<header class="receipt-brand"><img class="receipt-brand-logo" src="/assets/images/aegisflow%20(2).jpeg" alt="AegisFlow"><div><strong>AegisFlow</strong><small>${escapeHtml(sale.branch_name || '')}</small></div><span class="receipt-status ${sale.status === 'completed' ? 'status-good' : 'status-muted'}"><span></span>${escapeHtml(sale.status)}</span></header><div class="receipt-meta"><span>RECEIPT<strong>#${sale.sale_id}</strong></span><span>DATE<strong>${dateTime(sale.created_at)}</strong></span><span>SERVED BY<strong>${escapeHtml(sale.attendant)}</strong></span></div><div class="receipt-section-title">Items</div><div class="receipt-items">${lines.map((item) => `<div class="receipt-item"><span><strong>${escapeHtml(item.service_name)}</strong><small>${item.quantity} × ${money(item.unit_price)}${item.document_name ? ` · ${escapeHtml(item.document_name)}` : ''}</small></span><strong>${money(item.subtotal)}</strong></div>`).join('')}</div><div class="receipt-total"><span>Total paid</span><strong>${money(sale.total_amount)}</strong></div><div class="receipt-section-title">Payment details</div><div class="receipt-payments">${payments.map((payment) => `<div><span>${payment.method === 'mpesa' ? 'M-Pesa' : 'Cash'}${payment.mpesa_code ? ` · ${escapeHtml(payment.mpesa_code)}` : ''}${Number(payment.cash_received) > Number(payment.amount) ? ` · Received ${money(payment.cash_received)}` : ''}${Number(payment.change_due) > 0 ? ` · Change ${money(payment.change_due)}` : ''}</span><strong>${money(payment.amount)}</strong></div>`).join('')}</div><footer class="receipt-thanks"><i class="bi bi-check2-circle"></i><strong>Thank you for choosing us.</strong><span>We appreciate your business.</span></footer>`;

  const [printerData, deviceData] = await Promise.all([
    api(`/printers?branchId=${sale.branch_id}`),
    api(`/devices?branchId=${sale.branch_id}`),
  ]);
  const devices = deviceData.devices || [];
  const printers = (printerData.printers || []).filter((printer) => ['receipt', 'bw', 'color'].includes(printer.printer_type) && printer.is_active !== false);
  $('receiptPrinter').innerHTML = '<option value="">Choose a printer</option>' + printers.map((printer) => {
    const name = (printer.windows_printer_name || printer.name).toLowerCase();
    const device = devices.find((item) => item.device_kind === 'printer' && item.device_name.toLowerCase() === name);
    const state = device?.is_online === true ? 'Ready' : device?.is_online === false ? 'Offline' : 'Status unknown';
    const typeLabel = printer.printer_type === 'bw' ? 'B&W' : printer.printer_type === 'color' ? 'Colour' : 'Receipt';
    return `<option value="${printer.printer_id}" data-state="${state}">${escapeHtml(printer.name)} · ${typeLabel}${printer.is_receipt_default ? ' · Default' : ''} · ${state}</option>`;
  }).join('');
  if (!printers.length) showAlert('receiptAlert', 'No active printer is available for this branch. Ask an admin to add one.');
  else {
    const salePrinter = printers.find((printer) => Number(printer.printer_id) === Number(lines.find((item) => item.printer_id)?.printer_id));
    const defaultPrinter = salePrinter || printers.find((printer) => printer.is_receipt_default) ||
      printers.find((printer) => printer.printer_type === 'bw' || printer.printer_type === 'color') || printers[0];
    $('receiptPrinter').value = String(defaultPrinter.printer_id);
  }
  if (printers.length && new URLSearchParams(location.search).get('autoPrint') === '1') {
    const cleanUrl = new URL(location.href);
    cleanUrl.searchParams.delete('autoPrint');
    history.replaceState({}, '', cleanUrl);
    const selectedPrinter = printers.find((printer) => Number(printer.printer_id) === Number($('receiptPrinter').value));
    if (selectedPrinter && !sessionStorage.getItem(`receipt-auto-${sale.sale_id}`)) {
      await queueReceipt(selectedPrinter.printer_id, sale.sale_id);
    }
  }
  if (printDispatchId) refreshPrintDispatchStatus();
} catch (error) {
  $('receiptContent').innerHTML = `<div class="empty-state">${escapeHtml(error.message)}</div>`;
}

async function queueReceipt(printerId, saleId = id) {
  const button = $('printReceipt');
  button.disabled = true;
  try {
    const result = await api(`/sales/${encodeURIComponent(saleId)}/receipt/print`, { method: 'POST', body: { printerId: Number(printerId) } });
    sessionStorage.setItem(`receipt-auto-${saleId}`, 'queued');
    showAlert('receiptAlert', `Receipt queued for ${result.printer}.`, 'success');
  } catch (error) {
    showAlert('receiptAlert', error.message);
  } finally {
    button.disabled = false;
  }
}

$('printReceipt').addEventListener('click', async () => {
  const printer = $('receiptPrinter').selectedOptions[0];
  if (!$('receiptPrinter').value) { showAlert('receiptAlert', 'Choose a printer first.'); return; }
  if (printer.dataset.state === 'Offline') { showAlert('receiptAlert', 'That printer is offline. Select another printer or retry when it is online.'); return; }
  await queueReceipt($('receiptPrinter').value);
});
