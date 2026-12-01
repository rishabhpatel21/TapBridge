const statusEl = document.getElementById('status');
const qrEl = document.getElementById('qr');
const qrPlaceholderEl = document.getElementById('qr-placeholder');
const messageEl = document.getElementById('message');

const update = (payload) => {
  if (statusEl && payload.status) statusEl.textContent = payload.status;
  if (qrEl && payload.qrDataUrl) {
    qrEl.src = payload.qrDataUrl;
    qrEl.classList.add('visible');
    if (qrPlaceholderEl) qrPlaceholderEl.classList.add('hidden');
  } else if (qrPlaceholderEl && payload.status === 'error') {
    qrPlaceholderEl.textContent = 'QR unavailable';
  }
  if (messageEl) {
    const showMessage = payload.status !== 'running' && Boolean(payload.message);
    messageEl.style.display = showMessage ? 'block' : 'none';
    messageEl.textContent = showMessage ? payload.message : '';
  }
};

if (window.tapbridge && window.tapbridge.onStatus) {
  window.tapbridge.onStatus(update);
}
