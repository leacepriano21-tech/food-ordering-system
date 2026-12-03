/** Brief, non-blocking notification. Uses a polite live region so screen readers announce it too. */
let hideTimer;

export function showToast(message, { duration = 2500 } = {}) {
  let toast = document.getElementById('toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast';
    toast.className = 'toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.append(toast);
  }

  toast.textContent = message;
  toast.classList.add('toast--visible');
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => toast.classList.remove('toast--visible'), duration);
}
