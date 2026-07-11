const API_BASE = '/api/mocks';
const META_ENDPOINT = '/api/meta';
const TOKEN_STORAGE_KEY = 'mockhub-admin-token';
let memoryToken = '';

/** 表示 MockHub API 返回的可展示错误。 */
export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

/** 返回当前会话中的管理令牌。 */
export function getAdminToken() {
  try {
    return sessionStorage.getItem(TOKEN_STORAGE_KEY) || memoryToken;
  } catch {
    return memoryToken;
  }
}

/** 在当前浏览器会话中保存管理令牌。 */
export function setAdminToken(token) {
  memoryToken = String(token).trim();
  try {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, memoryToken);
  } catch {
    // sessionStorage 不可用时保留在当前页面内存中。
  }
}

/** 清除当前会话中的管理令牌。 */
export function clearAdminToken() {
  memoryToken = '';
  try {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // sessionStorage 不可用时无需额外处理。
  }
}

/** 解析 FastAPI 错误响应为稳定中文提示。 */
async function readError(response) {
  try {
    const data = await response.json();
    if (typeof data.detail === 'string') return data.detail;
    if (Array.isArray(data.detail)) return data.detail.map((item) => item.msg).filter(Boolean).join('；');
  } catch {
    // 非 JSON 错误继续使用状态码兜底。
  }
  if (response.status === 401) return '管理令牌无效或缺失';
  if (response.status === 404) return '请求的资源不存在';
  return `请求失败（HTTP ${response.status}）`;
}

/** 执行管理或元数据请求，并按需注入管理令牌。 */
async function request(url, options = {}, requiresAuth = false) {
  const headers = new Headers(options.headers || {});
  if (requiresAuth) {
    const token = getAdminToken();
    if (token) headers.set('X-MockHub-Token', token);
  }
  const response = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers,
  });
  if (!response.ok) throw new ApiError(await readError(response), response.status);
  if (response.status === 204) return null;
  return response.json();
}

/** 获取工作台初始化所需的公开服务能力。 */
export function getMeta() {
  return request(META_ENDPOINT);
}

/** 获取全部 Mock API。 */
export function listMocks() {
  return request(API_BASE, {}, true);
}

/** 创建一条 Mock API。 */
export function createMock(payload) {
  return request(API_BASE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }, true);
}

/** 更新指定 Mock API。 */
export function updateMock(id, payload) {
  return request(`${API_BASE}/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }, true);
}

/** 删除指定 Mock API。 */
export function deleteMock(id) {
  return request(`${API_BASE}/${id}`, { method: 'DELETE' }, true);
}

/** 批量删除 Mock API。 */
export function deleteMocks(ids) {
  return request(API_BASE, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  }, true);
}
