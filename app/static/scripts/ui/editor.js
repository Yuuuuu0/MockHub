import { iconMarkup } from '../icons.js';
import {
  copyText,
  describeJson,
  normalizePath,
  validateRoutePath,
} from '../utils.js';

const dialog = document.getElementById('editorDialog');
const form = document.getElementById('editorForm');
const eyebrow = document.getElementById('editorEyebrow');
const title = document.getElementById('editorTitle');
const description = document.getElementById('editorDescription');
const closeButton = document.getElementById('editorCloseButton');
const cancelButton = document.getElementById('editorCancelButton');
const submitButton = document.getElementById('editorSubmitButton');
const submitLabel = document.getElementById('editorSubmitLabel');
const nameInput = document.getElementById('mockNameInput');
const pathInput = document.getElementById('mockPathInput');
const responseInput = document.getElementById('responseBodyInput');
const nameError = document.getElementById('mockNameError');
const pathError = document.getElementById('mockPathError');
const responseError = document.getElementById('responseBodyError');
const endpointPreviewValue = document.getElementById('endpointPreviewValue');
const jsonStatus = document.getElementById('jsonValidationStatus');
const formError = document.getElementById('editorFormError');
const formatButton = document.getElementById('formatJsonButton');
const minifyButton = document.getElementById('minifyJsonButton');
const copyButton = document.getElementById('copyJsonButton');

const DEFAULT_RESPONSE = '{\n  "code": 200,\n  "data": []\n}';

let options = null;
let editorState = {
  mode: 'create',
  id: null,
  initialSnapshot: '',
  pending: false,
};

/** 将字段错误同步到文本、aria-invalid 和可见状态。 */
function setFieldError(input, errorElement, message, visible) {
  const show = Boolean(message && visible);
  input.setAttribute('aria-invalid', String(Boolean(message)));
  errorElement.textContent = message || '';
  errorElement.hidden = !show;
}

/** 返回当前编辑器数据快照，用于脏数据判断。 */
function snapshot() {
  return JSON.stringify({
    name: nameInput.value,
    path: pathInput.value,
    response_body: responseInput.value,
  });
}

/** 校验名称并返回错误文本。 */
function validateName() {
  const name = nameInput.value.trim();
  if (!name) return '请输入 API 名称';
  if (name.length > 200) return 'API 名称不能超过 200 个字符';
  return '';
}

/** 校验路径与服务端规则、现有路径是否冲突。 */
function validatePath() {
  const raw = pathInput.value.trim();
  const path = normalizePath(raw);
  const routeError = validateRoutePath(raw);
  if (routeError) return routeError;

  const duplicate = options.getMocks().find((mock) => mock.id !== editorState.id && normalizePath(mock.path) === path);
  if (duplicate) return `路由路径已被「${duplicate.name}」使用`;
  return '';
}

/** 解析 JSON 并返回结构描述或错误。 */
function validateJson() {
  const value = responseInput.value.trim();
  if (!value) return { error: '请输入 Mock 出参 JSON' };
  try {
    const parsed = JSON.parse(value);
    return { parsed, description: describeJson(value) };
  } catch (error) {
    return { error: `JSON 语法错误：${error.message}` };
  }
}

/** 更新 JSON 实时合法性状态。 */
function renderJsonStatus(result) {
  const valid = !result.error;
  jsonStatus.dataset.status = valid ? 'valid' : 'invalid';
  jsonStatus.innerHTML = `${iconMarkup(valid ? 'check' : 'alert')} ${valid ? `合法 · ${result.description}` : 'JSON 无效'}`;
}

/** 校验整个编辑器，并按交互阶段决定是否显示字段错误。 */
function validateEditor(showAll = false) {
  const nameMessage = validateName();
  const pathMessage = validatePath();
  const jsonResult = validateJson();
  setFieldError(nameInput, nameError, nameMessage, showAll || nameInput.dataset.touched === 'true');
  setFieldError(pathInput, pathError, pathMessage, showAll || pathInput.dataset.touched === 'true');
  setFieldError(responseInput, responseError, jsonResult.error || '', showAll || responseInput.dataset.touched === 'true');
  renderJsonStatus(jsonResult);
  endpointPreviewValue.textContent = pathInput.value.trim()
    ? `${window.location.origin}${normalizePath(pathInput.value)}`
    : '—';
  const valid = !nameMessage && !pathMessage && !jsonResult.error;
  submitButton.disabled = editorState.pending || !valid;
  return valid;
}

/** 切换提交中的禁用和按钮反馈状态。 */
function setPending(pending) {
  editorState.pending = pending;
  submitButton.disabled = pending;
  submitButton.classList.toggle('is-loading', pending);
  submitLabel.textContent = pending ? '正在保存…' : editorState.mode === 'edit' ? '保存修改' : '创建接口';
  closeButton.disabled = pending;
  cancelButton.disabled = pending;
  formatButton.disabled = pending;
  minifyButton.disabled = pending;
  copyButton.disabled = pending;
  if (!pending) validateEditor(false);
}

/** 显示服务端返回的表单级错误。 */
function showFormError(message) {
  formError.textContent = message;
  formError.hidden = false;
  formError.focus?.();
}

/** 请求关闭编辑器，存在未保存修改时先确认。 */
async function requestClose() {
  if (editorState.pending) return;
  const dirty = snapshot() !== editorState.initialSnapshot;
  if (dirty) {
    const confirmed = await options.confirmDiscard();
    if (!confirmed) return;
  }
  dialog.close();
}

/** 格式化或压缩当前合法 JSON。 */
function transformJson(space) {
  const result = validateJson();
  if (result.error) {
    responseInput.dataset.touched = 'true';
    validateEditor(true);
    responseInput.focus();
    return;
  }
  responseInput.value = JSON.stringify(result.parsed, null, space);
  validateEditor(false);
}

/** 初始化编辑器事件和业务回调。 */
export function initializeEditor(configuration) {
  options = configuration;

  [nameInput, pathInput, responseInput].forEach((input) => {
    input.addEventListener('input', () => {
      formError.hidden = true;
      validateEditor(false);
    });
    input.addEventListener('blur', () => {
      input.dataset.touched = 'true';
      validateEditor(false);
    });
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    [nameInput, pathInput, responseInput].forEach((input) => { input.dataset.touched = 'true'; });
    if (!validateEditor(true)) {
      [nameInput, pathInput, responseInput].find((input) => input.getAttribute('aria-invalid') === 'true')?.focus();
      return;
    }

    setPending(true);
    formError.hidden = true;
    const payload = {
      name: nameInput.value.trim(),
      path: normalizePath(pathInput.value),
      response_body: responseInput.value.trim(),
    };
    try {
      await options.onSave(payload, { mode: editorState.mode, id: editorState.id });
      editorState.initialSnapshot = snapshot();
      dialog.close();
    } catch (error) {
      showFormError(error.message || '保存失败，请稍后重试');
    } finally {
      setPending(false);
    }
  });

  closeButton.addEventListener('click', requestClose);
  cancelButton.addEventListener('click', requestClose);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    requestClose();
  });
  formatButton.addEventListener('click', () => transformJson(2));
  minifyButton.addEventListener('click', () => transformJson(0));
  copyButton.addEventListener('click', async () => {
    try {
      await copyText(responseInput.value);
      options.showToast('JSON 响应已复制', { tone: 'success' });
    } catch (error) {
      options.showToast(error.message, { tone: 'danger' });
    }
  });

  document.addEventListener('keydown', (event) => {
    if (!dialog.open || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return;
    event.preventDefault();
    form.requestSubmit();
  });
}

/** 以创建、复制或编辑模式打开右侧抽屉。 */
export function openEditor({ mode = 'create', mock = null, draft = null } = {}) {
  editorState.mode = mode;
  editorState.id = mode === 'edit' ? mock?.id ?? null : null;
  editorState.pending = false;
  form.reset();
  formError.hidden = true;
  [nameInput, pathInput, responseInput].forEach((input) => {
    delete input.dataset.touched;
    input.removeAttribute('aria-invalid');
  });
  nameError.hidden = true;
  pathError.hidden = true;
  responseError.hidden = true;

  const source = mode === 'edit' ? mock : draft;
  nameInput.value = source?.name || '';
  pathInput.value = source?.path || '';
  responseInput.value = source?.response_body || DEFAULT_RESPONSE;

  const isEdit = mode === 'edit';
  eyebrow.textContent = isEdit ? 'Edit endpoint' : draft ? 'Duplicate endpoint' : 'Create endpoint';
  title.textContent = isEdit ? '编辑 Mock API' : draft ? '复制为新 Mock' : '新建 Mock API';
  description.textContent = isEdit ? '修改后将立即影响当前接口响应。' : '配置一个可立即访问的 JSON 接口。';
  submitLabel.textContent = isEdit ? '保存修改' : '创建接口';
  validateEditor(false);
  editorState.initialSnapshot = snapshot();

  if (!dialog.open) dialog.showModal();
  queueMicrotask(() => nameInput.focus());
}

/** 返回编辑抽屉当前是否打开。 */
export function isEditorOpen() {
  return dialog.open;
}
