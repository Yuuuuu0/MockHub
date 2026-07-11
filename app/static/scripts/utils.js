/** 转义插入 HTML 模板的动态文本。 */
export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

/** 将用户输入规范化为服务端一致的绝对路由路径。 */
export function normalizePath(value) {
  const clean = String(value ?? '').trim().replace(/^\/+|\/+$/g, '');
  return clean ? `/${clean}` : '/';
}

/** 按服务端规则校验路由路径，并返回空字符串或可展示错误。 */
export function validateRoutePath(value, adminPath = window.location.pathname) {
  const path = normalizePath(value);
  if (path === '/') return '请输入有效的路由路径，例如 /api/users';

  const segments = path.split('/');
  const hasInvalidSyntax = /[{}?#%\\\s\u0000-\u001f\u007f]/.test(path)
    || path.includes('//')
    || segments.some((segment) => segment === '.' || segment === '..');
  if (hasInvalidSyntax) return '路由路径包含不受支持的字符或路径段';

  const normalizedAdminPath = normalizePath(adminPath);
  if (path === '/favicon.ico') return '路由路径不能使用系统保留路径';
  const reservedPrefixes = [
    '/api/mocks',
    '/api/meta',
    '/health',
    '/static',
    '/docs',
    '/redoc',
    '/openapi.json',
    normalizedAdminPath,
  ].filter((prefix) => prefix !== '/');
  if (reservedPrefixes.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) {
    return '路由路径不能使用系统保留前缀';
  }
  return '';
}

/** 计算 UTF-8 文本字节数。 */
export function textByteLength(value) {
  return new TextEncoder().encode(String(value ?? '')).length;
}

/** 将字节数格式化为紧凑的人类可读文本。 */
export function formatBytes(bytes) {
  const safeBytes = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  if (safeBytes < 1024) return `${safeBytes} B`;
  if (safeBytes < 1024 ** 2) return `${(safeBytes / 1024).toFixed(safeBytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(safeBytes / 1024 ** 2).toFixed(1)} MB`;
}

/** 兼容 SQLite UTC 时间字符串并返回 Date。 */
export function parseTimestamp(value) {
  if (!value) return null;
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value)
    ? value
    : `${String(value).replace(' ', 'T')}Z`;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** 格式化列表中的相对更新时间。 */
export function formatRelativeTime(value) {
  const date = parseTimestamp(value);
  if (!date) return '未知';
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const units = [
    ['year', 60 * 60 * 24 * 365],
    ['month', 60 * 60 * 24 * 30],
    ['day', 60 * 60 * 24],
    ['hour', 60 * 60],
    ['minute', 60],
  ];
  const formatter = new Intl.RelativeTimeFormat('zh-CN', { numeric: 'auto' });
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return formatter.format(Math.round(seconds / size), unit);
  }
  return '刚刚';
}

/** 返回可放入 title 的绝对时间。 */
export function formatAbsoluteTime(value) {
  const date = parseTimestamp(value);
  if (!date) return '未知时间';
  return new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

/** 描述 JSON 根节点结构，解析失败时返回原始文本类型。 */
export function describeJson(value) {
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return `数组 · ${parsed.length} 项`;
    if (parsed && typeof parsed === 'object') return `对象 · ${Object.keys(parsed).length} 字段`;
    if (parsed === null) return 'null';
    return typeof parsed === 'string' ? '字符串' : typeof parsed === 'number' ? '数字' : '布尔值';
  } catch {
    return '原始文本';
  }
}

/** 使用 Clipboard API 复制文本，并为非安全上下文提供 DOM 回退。 */
export async function copyText(value) {
  const text = String(value ?? '');
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // 权限受限时继续使用兼容性回退。
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.append(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  if (!copied) throw new Error('浏览器未允许复制到剪贴板');
}

/** 将对象下载为格式化 JSON 文件。 */
export function downloadJson(data, filename) {
  const blob = new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** 返回适合导出文件名的本地日期。 */
export function fileDateStamp() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 为复制操作生成不与现有路径冲突的新路径。 */
export function createCopyPath(path, existingPaths) {
  const normalized = normalizePath(path);
  const base = normalized === '/' ? '/mock' : normalized;
  let candidate = `${base}-copy`;
  let suffix = 2;
  while (existingPaths.has(candidate)) {
    candidate = `${base}-copy-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

/** 构造可直接粘贴到 shell 的 GET cURL 命令。 */
export function buildCurl(url) {
  const escaped = String(url).replaceAll("'", "'\\''");
  return `curl --request GET --include '${escaped}'`;
}

/** 读取并解析用户选择的 JSON 文件。 */
export async function readJsonFile(file) {
  const text = await file.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('所选文件不是合法的 JSON');
  }
}
