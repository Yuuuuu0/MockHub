# MockHub

MockHub 是一个轻量级 Mock API 管理系统，提供 Web 管理页面和动态 Mock API 服务。你可以在页面中配置 API 名称、路由路径和 JSON 出参，外部系统请求对应路由时会直接获得配置的 JSON 响应。

## 功能

- 新增、编辑、删除、批量删除 Mock API
- 每个 Mock API 包含：API 名称、路由路径、Mock 出参 JSON
- 外部系统可通过 HTTP 请求配置的路由获取 Mock 响应
- 响应 `Content-Type` 为 `application/json`
- 默认最多允许创建 100 个 Mock API，避免异常写入撑爆本地数据库
- 管理页面路径可通过环境变量 `MOCKHUB_ADMIN_PATH` 自定义
- 数据持久化到本地 SQLite 文件
- 支持 Docker 一键部署

## 目录结构

```text
MockHub/
├── app/
│   ├── __init__.py
│   ├── db.py              # SQLite 持久化逻辑
│   ├── main.py            # FastAPI 应用入口和路由
│   ├── models.py          # 请求/响应模型
│   └── static/
│       ├── index.html     # Web 管理页面
│       ├── style.css      # 页面样式
│       └── app.js         # 页面交互逻辑
├── data/                  # SQLite 数据目录（运行后生成 mockhub.db）
├── Dockerfile
├── docker-compose.yml
├── requirements.txt
└── README.md
```

## 本地开发运行

### 1. 创建虚拟环境

```bash
python3 -m venv .venv
source .venv/bin/activate
```

### 2. 安装依赖

```bash
pip install -r requirements.txt
```

### 3. 启动服务

```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

打开浏览器访问：

```text
http://localhost:8000/admin
```

如需自定义管理页面路径：

```bash
MOCKHUB_ADMIN_PATH=/your-secret-admin uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

## Docker 部署

```bash
docker compose up -d
```

启动后访问：

```text
http://localhost:8000/admin
```

SQLite 数据会持久化在宿主机的 `./data/mockhub.db`。

如服务部署在公网，建议把 `docker-compose.yml` 中的 `MOCKHUB_ADMIN_PATH` 改成不容易猜到的路径，例如：

```yaml
environment:
  - MOCKHUB_DATA_DIR=/app/data
  - MOCKHUB_ADMIN_PATH=/your-secret-admin
```

修改后重新执行：

```bash
docker compose up -d --build
```

## 使用示例

在 Web 页面新建一个 Mock API：

- API 名称：获取用户列表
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

保存后，任意外部系统请求：

```bash
curl http://localhost:8000/api/users
```

将得到配置的 JSON 响应。

## 管理接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/mocks` | 获取 Mock API 列表 |
| `POST` | `/api/mocks` | 创建 Mock API |
| `PUT` | `/api/mocks/{id}` | 更新 Mock API |
| `DELETE` | `/api/mocks/{id}` | 删除 Mock API |
| `DELETE` | `/api/mocks` | 批量删除 Mock API，请求体为 `{ "ids": [1, 2, 3] }` |

业务 Mock 路由通过动态路由匹配，支持 `GET`、`POST`、`PUT`、`DELETE`、`PATCH`、`OPTIONS`、`HEAD`。

## 安全与限制

- 管理页面默认路径为 `/admin`，可通过 `MOCKHUB_ADMIN_PATH` 配置。
- 根路径 `/` 只返回服务元信息，不直接暴露管理页面。
- Mock API 总数固定限制为 100 个。
- 自定义 Mock 路由不能使用 `/`、管理页面路径、`/api/mocks`、`/static`、`/docs`、`/redoc`、`/openapi.json` 等系统路径。
