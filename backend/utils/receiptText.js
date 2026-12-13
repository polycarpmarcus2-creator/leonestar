const WIDTH = 32;
const LINE = '-'.repeat(WIDTH);

function centre(text) {
  const clean = String(text).slice(0, WIDTH);
  const space = Math.floor((WIDTH - clean.length) / 2);
  return ' '.repeat(space) + clean;
}

function twoColumns(left, right) {
  const rightText = String(right);
  const leftText = String(left).slice(0, WIDTH - rightText.length - 1);
  return leftText.padEnd(WIDTH - rightText.length) + rightText;
}

function wrap(text, width = WIDTH) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length > width && line) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export function buildReceiptText({ sale, items, payments, branchLocation, brandName = 'Leonestar Cyber' }) {
  const when = new Date(sale.created_at).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const lines = [];

  lines.push(centre(String(brandName).toUpperCase()));
  lines.push(centre(sale.branch_name.toUpperCase()));

  if (branchLocation) {
    lines.push(centre(branchLocation));
  }

  lines.push(LINE);
  lines.push(`Receipt #${sale.sale_id}`);
  lines.push(when);
  lines.push(`Served by: ${sale.attendant}`);
  lines.push('Amounts in KSh');

  if (sale.status === 'voided') {
    lines.push(centre('*** VOIDED ***'));
  }

  lines.push(LINE);

  for (const item of items) {
    const title = item.document_name ? `${item.service_name}: ${item.document_name}` : item.service_name;
    lines.push(...wrap(title));
    lines.push(twoColumns(`${item.quantity} x ${Number(item.unit_price).toFixed(2)}`, Number(item.subtotal).toFixed(2)));
  }

  lines.push(LINE);
  lines.push(twoColumns('TOTAL KSh', Number(sale.total_amount).toFixed(2)));

  for (const payment of payments) {
    const label = payment.method === 'mpesa' ? `M-Pesa ${payment.mpesa_code}` : 'Cash';
    lines.push(twoColumns(label, Number(payment.amount).toFixed(2)));
  }

  lines.push(LINE);
  lines.push(centre('Thank you!'));

  return lines.join('\n');
}
