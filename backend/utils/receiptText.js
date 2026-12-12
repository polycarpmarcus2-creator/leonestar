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

function describeItem(item) {
  if (item.print_job_id) {
    const name = item.document_name || item.service_name;
    return `${name} (${item.quantity} pg)`;
  }

  return `${item.quantity} x ${item.service_name}`;
}

export function buildReceiptText({ sale, items, payments, branchLocation }) {
  const when = new Date(sale.created_at).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const lines = [];

  lines.push(centre(sale.branch_name.toUpperCase()));

  if (branchLocation) {
    lines.push(centre(branchLocation));
  }

  lines.push(LINE);
  lines.push(`Receipt #${sale.sale_id}`);
  lines.push(when);
  lines.push(`Served by: ${sale.attendant}`);

  if (sale.status === 'voided') {
    lines.push(centre('*** VOIDED ***'));
  }

  lines.push(LINE);

  for (const item of items) {
    lines.push(twoColumns(describeItem(item), item.subtotal));
  }

  lines.push(LINE);
  lines.push(twoColumns('TOTAL', sale.total_amount));

  for (const payment of payments) {
    const label = payment.method === 'mpesa' ? `M-Pesa ${payment.mpesa_code}` : 'Cash';
    lines.push(twoColumns(label, payment.amount));
  }

  lines.push(LINE);
  lines.push(centre('Thank you!'));

  return lines.join('\n');
}