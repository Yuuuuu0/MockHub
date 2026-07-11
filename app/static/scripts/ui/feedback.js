import { iconMarkup } from '../icons.js';

const toastRegion = document.getElementById('toastRegion');
const confirmDialog = document.getElementById('confirmDialog');
const confirmTitle = document.getElementById('confirmTitle');
const confirmMessage = document.getElementById('confirmMessage');
const confirmDetails = document.getElementById('confirmDetails');
const confirmCancelButton = document.getElementById('confirmCancelButton');
const confirmActionButton = document.getElementById('confirmActionButton');
const confirmIcon = document.getElementById('confirmIcon');

let confirmResolver = null;

/** 移除指定 Toast，同时清理定时器。 */
function removeToast(toast) {
  if (!toast?.isConnected) return;
  clearTimeout(Number(toast.dataset.timer));
  toast.remove();
}

/** 展示自动消失、可手动关闭的非阻塞反馈。 */
export function showToast(message, { title = '', tone = 'info', duration = 4200 } = {}) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.dataset.tone = tone;
  toast.setAttribute('role', tone === 'danger' ? 'alert' : 'status');

  const iconName = tone === 'success' ? 'check' : tone === 'danger' || tone === 'warning' ? 'alert' : 'info';
  const icon = document.createElement('span');
  icon.className = 'toast__icon';
  icon.innerHTML = iconMarkup(iconName);

  const body = document.createElement('div');
  body.className = 'toast__body';
  if (title) {
    const heading = document.createElement('strong');
    heading.textContent = title;
    body.append(heading);
  }
  const text = document.createElement('p');
  text.textContent = message;
  body.append(text);

  const close = document.createElement('button');
  close.className = 'toast__close';
  close.type = 'button';
  close.setAttribute('aria-label', '关闭通知');
  close.innerHTML = iconMarkup('x');
  close.addEventListener('click', () => removeToast(toast));

  toast.append(icon, body, close);
  toastRegion.append(toast);
  while (toastRegion.childElementCount > 4) removeToast(toastRegion.firstElementChild);
  toast.dataset.timer = String(setTimeout(() => removeToast(toast), duration));
  return toast;
}

/** 完成当前确认操作并关闭弹窗。 */
function resolveConfirmation(value) {
  const resolver = confirmResolver;
  confirmResolver = null;
  if (confirmDialog.open) confirmDialog.close();
  resolver?.(value);
}

confirmCancelButton.addEventListener('click', () => resolveConfirmation(false));
confirmActionButton.addEventListener('click', () => resolveConfirmation(true));
confirmDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  resolveConfirmation(false);
});
confirmDialog.addEventListener('close', () => {
  if (confirmResolver) resolveConfirmation(false);
});

/** 使用自定义 dialog 请求用户确认危险或不可逆操作。 */
export function confirmAction({
  title,
  message,
  confirmLabel = '确认',
  tone = 'danger',
  details = [],
}) {
  if (confirmResolver) resolveConfirmation(false);
  confirmTitle.textContent = title;
  confirmMessage.textContent = message;
  confirmActionButton.textContent = confirmLabel;
  confirmActionButton.className = `button ${tone === 'danger' ? 'button--danger' : 'button--primary'}`;
  confirmIcon.className = `modal__icon${tone === 'danger' ? '' : ' modal__icon--primary'}`;
  confirmIcon.innerHTML = iconMarkup(tone === 'danger' ? 'alert' : 'info');

  confirmDetails.replaceChildren();
  confirmDetails.hidden = details.length === 0;
  details.forEach((detail) => {
    const item = document.createElement('li');
    item.textContent = detail;
    confirmDetails.append(item);
  });

  confirmDialog.showModal();
  queueMicrotask(() => confirmCancelButton.focus());
  return new Promise((resolve) => {
    confirmResolver = resolve;
  });
}
