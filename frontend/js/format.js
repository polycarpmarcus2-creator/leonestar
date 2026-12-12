export function money(value) {
  const number = Number(value) || 0;

  return 'KSh ' + number.toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function dateTime(value) {
  if (!value) return '';

  return new Date(value).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}


export function showAlert(elementId, message, type = 'danger') {
  const box = document.getElementById(elementId);

  if (!box) return;

  box.className = `alert alert-${type}`;
  box.textContent = message;
  box.classList.remove('d-none');
}

export function hideAlert(elementId) {
  const box = document.getElementById(elementId);

  if (box) box.classList.add('d-none');
}


export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}