# MockHub

MockHub 是一个轻量级、自托管的 Mock API 工作台。它用 FastAPI 提供管理接口和动态 Mock 路由，用 SQLite 保存配置，适合个人开发、小团队联调和临时测试环境。

## 主要能力

- 新建、编辑、复制、删除和批量删除 Mock API。
- 搜索、排序、配额展示，以及 JSON 导入和导出。
- JSON 实时校验、格式化、压缩、复制和响应预览。
- 一键复制完整 URL、cURL，并在页面内快速请求测试。
- 深浅主题、响应式布局、键盘操作、加载/错误/空状态和操作反馈。
- 可选管理令牌，保护固定的 `/api/mocks` 管理接口。
- SQLite 持久化、原子容量限制、WAL 模式和健康检查。
- Docker 一键运行。

每个 Mock 当前由名称、路径和一份 JSON 响应组成。`GET`、`POST`、`PUT`、`DELETE`、`PATCH`、`OPTIONS`、`HEAD` 请求共用同一份响应，当前不会根据请求参数、请求体或方法选择不同场景。

## 快速开始

### 本地运行

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

打开：

```text
http://localhost:8000/admin
```

### Docker

推荐先设置管理令牌：

```bash
cp .env.example .env
# 编辑 .env，替换 MOCKHUB_ADMIN_TOKEN
docker compose up -d --build
```

SQLite 数据持久化在宿主机的 `./data/mockhub.db`。镜像包含健康检查，可通过下面的命令查看状态：

```bash
docker compose ps
```

## 配置

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `MOCKHUB_DATA_DIR` | `data` | SQLite 数据目录 |
| `MOCKHUB_ADMIN_PATH` | `/admin` | 管理页面路径；启动时会校验系统路径冲突 |
| `MOCKHUB_ADMIN_TOKEN` | 空 | 非空时，所有管理 API 必须提供令牌 |
| `MOCKHUB_MAX_MOCKS` | `100` | Mock 数量上限，范围 1–10000 |

例如：

```bash
MOCKHUB_DATA_DIR=/var/lib/mockhub \
MOCKHUB_ADMIN_PATH=/workspace \
MOCKHUB_ADMIN_TOKEN='your-token' \
MOCKHUB_MAX_MOCKS=300 \
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

管理页面会在服务启用令牌时显示认证弹窗，令牌只保存在当前浏览器标签页的 `sessionStorage`。直接调用管理 API 时使用：

```bash
curl -H 'X-MockHub-Token: your-token' http://localhost:8000/api/mocks
```

也支持：

```text
Authorization: Bearer your-token
```

> `MOCKHUB_ADMIN_PATH` 只改变页面地址，不是安全控制。公网部署必须使用管理令牌，并通过 HTTPS 反向代理限制访问；不要把隐藏路径当作鉴权。

## 使用示例

在管理页面创建：

- API 名称：`获取用户列表`
- 路由路径：`/api/users`
- Mock 出参：

```json
{
  "code": 200,
  "data": [
    { "id": 1, "name": "Alice" },
    { "id": 2, "name": "Bob" }
  ]
}
```

随后请求：

```bash
curl http://localhost:8000/api/users
```

## HTTP 接口

### 系统接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/` | 服务名称和版本 |
| `GET` | `/api/meta` | UI 初始化所需的非敏感配置 |
| `GET` | `/health` | 查询 SQLite 后返回就绪状态 |
| `GET` | `MOCKHUB_ADMIN_PATH` | 管理工作台 |

### 管理接口

设置 `MOCKHUB_ADMIN_TOKEN` 后，以下接口都需要令牌：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/mocks` | 获取 Mock 列表 |
| `POST` | `/api/mocks` | 创建 Mock |
| `PUT` | `/api/mocks/{id}` | 更新 Mock |
| `DELETE` | `/api/mocks/{id}` | 删除 Mock |
| `DELETE` | `/api/mocks` | 批量删除，请求体为 `{ "ids": [1, 2] }` |

### 动态 Mock 路由

除系统保留路径外，已配置路径由 catch-all 路由提供 JSON 响应。保存时会规范化首尾斜杠；请求时先精确匹配历史路径，再回退到规范路径，因此无需批量改写旧数据。

## 数据兼容与升级

本次重构没有修改 `mocks` 表结构：

```text
id, name, path, response_body, created_at, updated_at
```

已有 `mockhub.db` 可以直接继续使用。启动过程只会确保原表和数量限制触发器存在，并启用 WAL；不会修改、删除或重新编号历史记录。

升级前仍建议备份。最稳妥的方式是先停止服务再复制整个数据目录，或使用 SQLite Backup API 创建一致性快照。服务正在写入时，不建议只复制单个 `mockhub.db` 文件。

SQLite 适合单实例或单写者部署，不要让多个容器同时挂载并写入同一个数据库文件。未来如需增加 HTTP 方法、状态码、响应头、延迟、场景或请求日志，请参考 [项目评审与演进建议](docs/PROJECT_REVIEW.md) 中的迁移方案。

## 测试

```bash
pip install -r requirements-dev.txt
python -m unittest discover -s tests -v
```

测试覆盖真实 ASGI 路由、鉴权、CRUD、动态方法、严格 JSON、保留路径、容量并发、并行读取和历史非法 JSON。

## 目录结构

```text
MockHub/
├── app/
│   ├── config.py              # 环境配置与启动校验
│   ├── db.py                  # SQLite 初始化和 repository
│   ├── models.py              # API 请求/响应模型
│   ├── security.py            # 可选管理令牌鉴权
│   ├── services.py            # 路径、JSON 和业务规则
│   ├── main.py                # FastAPI 应用装配
│   ├── routers/
│   │   ├── management.py      # 管理 CRUD API
│   │   └── runtime.py         # 动态 Mock 路由
│   └── static/                # 原生 HTML/CSS/ES Modules 管理工作台
├── data/                      # SQLite 数据目录
├── docs/
│   └── PROJECT_REVIEW.md      # 功能、架构和迁移建议
├── tests/
│   └── test_app.py            # ASGI 与并发回归测试
├── Dockerfile
├── docker-compose.yml
├── requirements.txt
└── requirements-dev.txt
```
