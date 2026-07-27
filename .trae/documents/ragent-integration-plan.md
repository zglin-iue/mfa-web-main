# Ragent 企业级 RAG 集成至碳溯源平台 实施计划

## 概要

将 `nageoffer/ragent`（Java Spring Boot 3 + React/Vite 的企业级 Agentic RAG 平台）完整部署到本机，并在碳溯源平台（Next.js 16）导航栏新增「Agent」入口，点击后通过 iframe 嵌入 Ragent 前端，实现与碳溯源平台的无缝集成。整个过程**纯增量、不删减任何现有功能**：Ragent 源码零修改（仅配置 + 环境变量），碳溯源平台仅新增一个导航项与一个页面。数据接入完全复用 Ragent 自带的管理后台（文档上传 → 解析 → 分块 → 向量化 → 入库），无需额外编写 RAG 代码。

最终形态：访问 `http://localhost:3000/agent` → 平台外壳内 iframe 加载 Ragent 前端（`localhost:5173`）→ 用 `admin/admin` 登录后进入完整问答与管理后台。

---

## 现状分析

### 碳溯源平台（宿主，Next.js 16）
- 导航栏：`src/components/layout/Navbar.tsx`，`navItems` 数组现有 5 项（总览/贸易地图/数据清洗/3D地图/AI助手）。第 5 项「AI助手」指向 `/trade-map/assistant`（自研页面），**保留不动**。
- 根布局：`src/app/layout.tsx` 已渲染 `<Navbar />` 与悬浮的 `<GlobalAssistantWidget />`，`main` 区为 `flex min-h-0 flex-1 flex-col`，可承载全高 iframe。
- App Router 页面位于 `src/app/`。
- `dev` 脚本经 `scripts/dev-preflight.js` 启动，其中 `FLASK_PORT = 8081`（数据清洗 Flask 服务）——与 Ragent 的 RocketMQ broker 存在端口冲突，需处理。

### Ragent 项目（被集成，Java + React）
- 路径：`ragent-main/`（4 个 Maven 模块 `framework`/`infra-ai`/`bootstrap`/`mcp-server` + `frontend/` 前端）。
- 后端：Spring Boot 3.5.7 / Java 17，端口 `9090`，context-path `/api/ragent`。
- 前端：React 18 + Vite，端口 `5173`；`.env` 为 `VITE_API_BASE_URL=/api/ragent`，`vite.config.ts` 将 `/api` 代理到 `localhost:9090`，链路自洽。
- 默认配置（`bootstrap/src/main/resources/application.yaml`）：
  - 向量后端 `rag.vector.type=pg`（PostgreSQL + pgvector）→ **Milvus 可选**。
  - 关键词 `rag.keyword.type=none`、图谱 `rag.graph.type=none`、联网搜索关 → 默认只需向量通道。
  - 对象存储 `rag.storage.type=s3`，指向 RustFS（`localhost:9000`，rustfsadmin/rustfsadmin，桶 `ragent-sources` 私有 / `ragent-assets` 公共读）。
  - 依赖中间件：PostgreSQL(`5432`，db `ragent`，postgres/postgres)、Redis(`6379`，密码 `123456`)、RocketMQ(`9876`)、RustFS(`9000`)。
  - LLM 经环境变量注入：`BAILIAN_API_KEY`（Chat/Rerank/VLM）、`SILICONFLOW_API_KEY`（默认 Embedding `Qwen3-Embedding-8B`，维度 1536）、`AIHUBMIX_API_KEY`（可选）。可选 `MINERU_API_KEY`（PDF/Word/PPT 走 MinerU SaaS 解析，否则 Tika 本地解析）。
- 数据库脚本：`resources/database/schema_pg.sql`（含 `CREATE EXTENSION vector`）+ `init_data_pg.sql`（含默认账号 `admin/admin`）。
- MCP Server（独立应用，端口 `9099`）：可选，用于 Agent 工具调用。
- Docker 编排：`resources/docker/rocketmq-stack-5.2.0.compose.yaml`、`resources/docker/lightweight/milvus-stack-2.6.6.compose.yaml`（内含 RustFS）。

---

## 提议的改动

### 改动 1：部署中间件（PostgreSQL + Redis + RustFS + RocketMQ）

**目的**：提供 Ragent 运行所需的存储、缓存、消息队列与对象存储。默认 pgvector 配置下无需 Milvus。

**步骤**：
1. **PostgreSQL + pgvector**（必须用 `pgvector/pgvector` 镜像，非原生 `postgres`，否则 `CREATE EXTENSION vector` 失败）：
   ```bash
   docker run -d --name ragent-pg \
     -e POSTGRES_DB=ragent -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres \
     -p 5432:5432 pgvector/pgvector:pg16
   ```
   初始化（顺序固定）：
   ```bash
   psql -h 127.0.0.1 -U postgres -d ragent \
     -f ragent-main/resources/database/schema_pg.sql
   psql -h 127.0.0.1 -U postgres -d ragent \
     -f ragent-main/resources/database/init_data_pg.sql
   ```
2. **Redis**：
   ```bash
   docker run -d --name ragent-redis -p 6379:6379 \
     redis:7 redis-server --requirepass 123456
   ```
3. **RustFS**（S3 兼容存储，必需）。复用仓库 Milvus 栈中最省事，或单独起：
   ```bash
   docker run -d --name rustfs -p 9000:9000 -p 9001:9001 \
     rustfs/rustfs:1.0.0-alpha.72 \
     --address :9000 --console-enable \
     --access-key rustfsadmin --secret-key rustfsadmin /data
   ```
   创建两个桶（`ragent-sources` 私有、`ragent-assets` 公共读）：
   ```bash
   mc alias set local http://localhost:9000 rustfsadmin rustfsadmin
   mc mb local/ragent-sources && mc mb local/ragent-assets
   mc anonymous set download local/ragent-assets
   ```
4. **RocketMQ**（含端口冲突处理）。先改 `ragent-main/resources/docker/rocketmq-stack-5.2.0.compose.yaml` 中 `rmqbroker.ports`，注释 `8080`/`8081` 宿主映射（仅保留 `10911/10909/10912` 与 dashboard 的 `8082`），避免与 `dev-preflight.js` 的 `FLASK_PORT=8081` 冲突。RocketMQ 客户端经 NameServer(9876) 寻址，broker 内部端口在容器网络内仍可达，不受影响。Apple Silicon 改用 `rocketmq-stack-amd-5.2.0.compose.yaml`。启动：
   ```bash
   cd ragent-main/resources/docker
   docker compose -f rocketmq-stack-5.2.0.compose.yaml up -d
   ```
5. **LLM 密钥**（启动后端前导出，至少百炼 + SiliconFlow）：
   ```bash
   export BAILIAN_API_KEY=sk-xxxx      # Chat/Rerank/VLM
   export SILICONFLOW_API_KEY=sk-xxxx  # 默认 Embedding 必需
   export AIHUBMIX_API_KEY=sk-xxxx     # 可选
   export MINERU_API_KEY=xxxx          # 可选，PDF/Word/PPT 解析
   ```
6. **可选组件**：Milvus（仅 `rag.vector.type=milvus` 时）、LightRAG（图谱）、Elasticsearch（关键词）、Ollama（本地模型）——默认配置下均不需要。

### 改动 2：构建并启动 Ragent 后端（端口 9090）

**目的**：运行 RAG 核心服务。`bootstrap` 为主应用。

```bash
cd ragent-main
./mvnw -DskipTests clean package
# 产物：bootstrap/target/bootstrap-0.0.1-SNAPSHOT.jar
export BAILIAN_API_KEY=sk-xxxx SILICONFLOW_API_KEY=sk-xxxx AIHUBMIX_API_KEY=sk-xxxx
java -jar bootstrap/target/bootstrap-0.0.1-SNAPSHOT.jar
```
或开发期直接：`./mvnw -pl bootstrap -am spring-boot:run`。
启动校验：日志出现 `started` 且无「检索漏斗 / 模型档位」一致性校验失败即成功。

**可选**：MCP Server（端口 9099）：`./mvnw -pl mcp-server -am spring-boot:run`，用于 Agent 工具调用；不启动时主应用仍可运行。

### 改动 3：启动 Ragent 前端（端口 5173）

**目的**：提供问答与管理后台 UI。`.env` 与 `vite.config.ts` 无需改动。

```bash
cd ragent-main/frontend
npm install   # 首次
npm run dev   # Vite，5173
```
验证：浏览器开 `http://localhost:5173` → 跳转 `/login` → `admin/admin` 登录 → 进入 `/chat`。

### 改动 4：碳溯源平台导航栏新增「Agent」项

**文件**：`src/components/layout/Navbar.tsx`（仅新增，不改动现有 5 项）。

1. `lucide-react` 导入新增 `Bot`（已核实 `Bot` 图标在实装版本中存在）。
2. `navItems` 末尾追加：
   ```tsx
   { href: '/agent', label: 'Agent', icon: Bot, prefetch: false },
   ```

### 改动 5：新建 `/agent` 页面（iframe 嵌入 Ragent 前端）

**文件**：`src/app/agent/page.tsx`（新建）。服务端组件，iframe 占满导航栏下方视口（对齐 `h-[4.5rem]`）：

```tsx
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Agent | 全球原材料碳溯源平台",
  description: "Ragent 智能问答 Agent",
};

const RAGENT_FRONTEND_URL =
  process.env.RAGENT_FRONTEND_URL || "http://localhost:5173";

export default function AgentPage() {
  return (
    <div className="h-[calc(100vh-4.5rem)] w-full bg-white dark:bg-[#0F172A]">
      <iframe
        src={RAGENT_FRONTEND_URL}
        title="Ragent Agent"
        className="h-full w-full border-0"
        allow="clipboard-read; clipboard-write"
      />
    </div>
  );
}
```

**配套**：`.env.local`（不存在则新建，Next.js 自动加载）追加 `RAGENT_FRONTEND_URL=http://localhost:5173`。

### 改动 6：数据接入指导（无需写代码，全程在 Ragent 后台操作）

1. **登录后台**：iframe 内（或直接 `localhost:5173`）用 `admin/admin` 登录，`admin` 角色可见 `/admin/*`。
2. **知识库管理**：新建知识库（对应 `collectionName`，向量按库隔离）→ 上传文档（PDF/Word/PPT/Markdown/TXT/Excel）。后端走 Ingestion Pipeline：MinerU/Tika 解析 → `ChunkingStrategyFactory` 分块 → SiliconFlow Embedding 向量化（1536 维）→ pgvector 入库，原文/资产入 RustFS。
3. **检索调优**：意图树（多级分类、关联多知识库）、查询词映射（术语归一）、示例问题（首页标签）、检索漏斗（`recall-budget=20` → `rerank-candidate-limit=40` → `default-top-k=10`）。
4. **碳溯源语料建议**：建知识库 `carbon-trade-kb`，上传 `PRODUCT.md`、`DESIGN.md`、`中英文对照表.md`、贸易/铝消费说明文档；建意图节点「碳排放溯源/贸易流向/数据清洗」关联该库。
5. **进阶**：若需 Agent 调用碳溯源平台数据（如贸易地图查询），可在 `mcp-server` 模块扩展自定义工具（`SyncToolSpecification` 注册，LLM 自动提参调用）。
6. **验证闭环**：问答页查看回答来源/原文预览/推荐追问；后台「RAG Trace」查看每次问答 Run/Node 耗时与检索归因。

---

## 假设与决策

1. **集成方式**：iframe 嵌入（新建 `/agent` 路由），而非外链或新标签。理由：符合「集成到平台」诉求，平台外壳保留，且 Ragent 自带登录/管理后台/侧边栏完整可用，零功能删减。
2. **向量后端**：采用默认 pgvector（`rag.vector.type=pg`），不部署 Milvus，降低资源占用；Milvus 作为可选升级。
3. **部署目标**：本机本地部署（用户要求「部署到平台上」，平台即 `mfa-web-main` 本地工程）。
4. **端口冲突处理**：RocketMQ broker 注释 `8080`/`8081` 宿主映射以避开数据清洗 Flask(8081) 与平台占用，仅 dashboard(8082) 对外。这不影响 RocketMQ 生产/消费。
5. **MCP Server**（端口 9099，`mcp-server` 模块）：可选，不启动。MCP Server 是一个独立小程序，给 AI 提供「调用外部工具」的能力（内置示例：天气/票务/销售查询、联网搜索）。Ragent 区分两类意图——**知识类意图**走 RAG 检索（文档→分块→向量召回→生成），**工具类意图**走 MCP 工具。碳溯源问答几乎都是知识类问题，走 RAG 检索，不依赖 MCP Server；不启动仅丢失「查天气/票务/联网搜索」这类知识库外能力，系统会回退到知识库检索。将来若要让 Agent 调用碳溯源平台数据（如查贸易地图），再启动并在 `mcp-server` 模块扩展自定义工具即可。
6. **RAGENT_FRONTEND_URL 环境变量**：使 iframe 目标可配置，便于将来切换为生产 HTTPS 地址或 Next.js 反代。
7. **GlobalAssistantWidget**：在 `/agent` 页会悬浮于 iframe 之上。默认**保留**（严格遵守「禁止删减功能」）；如遮挡严重，后续可在组件内用 `usePathname()` 条件隐藏——属条件渲染非删除，需用户确认后再做。
8. **Next.js 16 兼容**：本页仅用 `export const metadata` 与服务端组件默认导出，均为 App Router 稳定特性；实施前快速浏览 `node_modules/next/dist/docs/` 确认无细微差异。

---

## 验证步骤

1. **中间件**：`docker ps` 确认 `ragent-pg`/`ragent-redis`/`rustfs`/RocketMQ 容器健康；`psql` 连 `ragent` 库可见 22 张业务表；`mc ls local` 可见两个桶。
2. **后端**：`curl http://localhost:9090/api/ragent/actuator/health`（或对应健康端点）返回 UP；启动日志无校验失败。
3. **前端**：`http://localhost:5173` 可登录 `admin/admin` 并进入 `/chat`。
4. **导航栏**：`http://localhost:3000` 顶部出现「Agent」项（共 6 项），其余 5 项不变。
5. **集成页**：点「Agent」→ URL 为 `/agent` → iframe 加载 Ragent 前端 → 登录后可问答；回答下方显示来源与推荐追问。
6. **数据闭环**：后台「入库任务」可见 Pipeline 节点日志；「RAG Trace」可见问答 Run/Node 详情。
7. **无回归**：原有「AI助手」(`/trade-map/assistant`)、数据清洗(`/download`)等页面功能正常，悬浮助手仍在。

**启动顺序**：中间件 → Ragent 后端(9090) → Ragent 前端(5173) → 碳溯源平台(`npm run dev`，3000) → 访问 `http://localhost:3000/agent`。

**改动文件清单**：
- 修改 `ragent-main/resources/docker/rocketmq-stack-5.2.0.compose.yaml`（注释 8080/8081 宿主映射）
- 修改 `src/components/layout/Navbar.tsx`（导入 Bot，navItems 追加 Agent 项）
- 新建 `src/app/agent/page.tsx`（iframe 页）
- 新建/追加 `.env.local`（`RAGENT_FRONTEND_URL`）
