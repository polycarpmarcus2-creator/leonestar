import { api } from './api.js';
import { initPage } from './layout.js';
import { money, showAlert } from './format.js';
const user = await initPage();
if (!user) throw new Error('Authentication required');

function displayName(name) {
  return (name || 'there').trim().toLocaleLowerCase('en-KE')
    .replace(/(^|[\s'-])\p{L}/gu, (letter) => letter.toLocaleUpperCase('en-KE'));
}

const fullName = displayName(user.fullName);
document.getElementById('welcomeName').textContent = fullName.split(/\s+/)[0] || 'there';
const now = new Date();
document.getElementById('welcomeDate').textContent = [
  new Intl.DateTimeFormat('en-KE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now),
  `Local time ${new Intl.DateTimeFormat('en-KE', { hour: 'numeric', minute: '2-digit' }).format(now)}`,
].join(' · ');

if (user.role === 'admin') {
  document.querySelector('.admin-shortcut')?.classList.remove('d-none');
  document.querySelector('.admin-report')?.classList.remove('d-none');
  document.querySelector('.admin-unbilled')?.classList.remove('d-none');
  loadAdminSnapshot();
  loadUnbilled();
}

function renderMix(rows){const methods=['cash','mpesa'];const totals=Object.fromEntries(methods.map(m=>[m,Number(rows.find(r=>r.method===m)?.total||0)]));const sum=Object.values(totals).reduce((a,b)=>a+b,0);document.getElementById('paymentMix').innerHTML=methods.map(m=>{const pct=sum?Math.round(totals[m]/sum*100):0;const label=m==='mpesa'?'M-Pesa':'Cash';return `<div class="payment-row"><span>${label}</span><div class="progress" role="progressbar" aria-label="${label}" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><div class="progress-bar" style="width:${pct}%"></div></div><strong>${money(totals[m])}</strong></div>`}).join('')+(sum?'':'<div class="small text-muted mt-3">No completed payments today.</div>')}
try {
  const data = await api('/reports/my-day');
  const totals = data.totals || {};
  const byMethod = Array.isArray(data.byMethod) ? data.byMethod : [];
  const count = Number(totals.sales_count || 0);
  const revenue = Number(totals.revenue || 0);
  const cash = Number(byMethod.find((row) => row.method === 'cash')?.total || 0);
  const mpesa = Number(byMethod.find((row) => row.method === 'mpesa')?.total || 0);
  const paymentsTotal = cash + mpesa;
  const cashPercent = paymentsTotal ? Math.round((cash / paymentsTotal) * 100) : 0;
  const mpesaPercent = paymentsTotal ? 100 - cashPercent : 0;

  document.getElementById('statCount').textContent = count.toLocaleString('en-KE');
  document.getElementById('statCountContext').textContent = `${count} receipt${count === 1 ? '' : 's'} issued today`;
  document.getElementById('statRevenue').textContent = money(revenue);
  document.getElementById('statRevenueContext').textContent = paymentsTotal
    ? `${cashPercent}% cash · ${mpesaPercent}% M-Pesa`
    : 'No payments recorded today';
  document.getElementById('statCash').textContent = money(cash);
  document.getElementById('statMpesa').textContent = money(mpesa);
  document.getElementById('shiftHeadline').textContent = `Counter is online — ${count} sale${count === 1 ? '' : 's'} logged today`;
  document.getElementById('shiftSummary').textContent = count
    ? `Average basket: ${money(revenue / count)} · Ready for the next checkout.`
    : 'No completed sales yet · Scan an item or start a new sale.';
  renderMix(byMethod);
} catch (error) {
  showAlert('homeAlert', error.message);
  for (const id of ['statCount', 'statRevenue', 'statCash', 'statMpesa']) {
    document.getElementById(id).textContent = '—';
  }
  document.getElementById('statCountContext').textContent = 'Today’s receipts unavailable';
  document.getElementById('statRevenueContext').textContent = 'Payment mix unavailable';
  document.getElementById('shiftHeadline').textContent = 'Daily sales status unavailable';
  document.getElementById('shiftSummary').textContent = 'Reconnect to refresh today’s completed sales.';
  document.getElementById('paymentMix').textContent = 'Payment totals are unavailable right now.';
}

async function loadAdminSnapshot(){try{const end=new Date(),start=new Date(end);start.setDate(end.getDate()-6);const iso=d=>{const local=new Date(d.getTime()-d.getTimezoneOffset()*60000);return local.toISOString().slice(0,10)};const report=await api(`/reports/summary?from=${iso(start)}&to=${iso(end)}`);const days=Array.isArray(report.byDay)?report.byDay:[];const max=Math.max(1,...days.map(d=>Number(d.revenue)||0));const revenue=days.reduce((sum,d)=>sum+(Number(d.revenue)||0),0);document.getElementById('adminRevenue').textContent=money(revenue);const map=new Map(days.map(d=>[d.day,d]));const all=Array.from({length:7},(_,i)=>{const date=new Date(start);date.setDate(start.getDate()+i);return {key:iso(date),date}});document.getElementById('revenueChart').innerHTML=all.map(({key,date})=>{const value=Number(map.get(key)?.revenue||0),height=value?Math.max(4,value/max*100):2,label=new Intl.DateTimeFormat('en-KE',{weekday:'short'}).format(date);return `<div class="chart-column" title="${label}: ${money(value)}"><span class="chart-bar" style="height:${height}%" role="img" aria-label="${label}: ${money(value)}"></span><span class="chart-label">${label}</span></div>`}).join('');document.getElementById('adminReportNote').textContent=days.length?'Completed sales across all branches.':'No completed sales in this period.'}catch(error){document.getElementById('adminReportNote').textContent='Admin report unavailable: '+error.message}}

async function loadUnbilled(){const rows=document.getElementById('unbilledRows'),summary=document.getElementById('unbilledSummary');try{const data=await api('/print-jobs?status=unbilled');const jobs=Array.isArray(data.jobs)?data.jobs:[];summary.textContent=jobs.length?`${jobs.length} unbilled job(s) in the latest 200 records.`:'No unbilled print jobs.';rows.innerHTML=jobs.slice(0,8).map(job=>`<tr><td>${new Date(job.printed_at||job.detected_at).toLocaleTimeString('en-KE',{hour:'2-digit',minute:'2-digit'})}</td><td>${job.printer_name||'—'}</td><td class="text-truncate" style="max-width:180px">${job.document_name||'Unnamed document'}</td><td>${Number(job.page_count)||0}</td><td>${money(job.amount||0)}</td></tr>`).join('')}catch(error){summary.textContent='Print monitoring unavailable: '+error.message;rows.replaceChildren()}}
document.getElementById('refreshUnbilled')?.addEventListener('click',loadUnbilled);
loadDevices();
function addCell(row,value){const cell=document.createElement('td');cell.textContent=value||'—';row.append(cell)}
async function loadDevices(){const rows=document.getElementById('deviceRows'),note=document.getElementById('deviceInventoryNote');if(!rows||!note)return;try{const data=await api('/devices');const devices=Array.isArray(data.devices)?data.devices:[];rows.replaceChildren();if(!devices.length){const row=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=5;cell.className='text-muted';cell.textContent='No devices reported yet. Start the counter agent and confirm its branch and API URL.';row.append(cell);rows.append(row);note.textContent='Device inventory updates automatically from the counter computer.';return}for(const device of devices){const row=document.createElement('tr');addCell(row,device.device_name);addCell(row,device.device_kind==='scanner'?'Scanner':'Printer');addCell(row,device.computer_name);addCell(row,device.driver_name);const cell=document.createElement('td'),badge=document.createElement('span');const lastSeen=Date.parse(device.last_seen_at||'');const fresh=Number.isFinite(lastSeen)&&Date.now()-lastSeen<180000;let label='Unknown';if(!fresh)label='Agent offline';else if(device.device_kind==='scanner')label='Detected';else if(device.is_online===false)label='Offline';else if(Number(device.detected_error_state)>2)label='Needs attention';else if([3,4,5].includes(Number(device.printer_status)))label=({3:'Idle',4:'Printing',5:'Warming up'})[Number(device.printer_status)];else if(device.is_online===true)label='Online';const bad=label==='Offline'||label==='Agent offline',warn=label==='Needs attention';badge.className=`badge ${bad?'text-bg-danger':warn?'text-bg-warning':label==='Unknown'?'text-bg-secondary':'text-bg-success'}`;badge.textContent=label;cell.append(badge);row.append(cell);rows.append(row)}note.textContent=`${devices.length} device(s) · Printer status refreshes from the counter agent; scanners appear when a WIA driver is available.`}catch(error){note.textContent='Device inventory unavailable: '+error.message;rows.replaceChildren()}}
document.getElementById('refreshDevices')?.addEventListener('click',loadDevices);
window.setInterval(loadDevices,10000);
