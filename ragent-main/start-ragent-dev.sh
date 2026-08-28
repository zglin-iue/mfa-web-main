#!/bin/bash
#================================================================
# Ragent 开发模式后端启动脚本（供 scripts/dev-preflight.js 调用）
# 特点：
#   - 复用 Docker 依赖（PostgreSQL / Redis / RocketMQ / RustFS）
#   - 仅在 jar 不存在时编译一次，之后直接启动，节省时间
#   - 若 9090 已被占用（后端已在运行），则跳过
#   - 后端以 nohup 方式启动，PID 写入 /tmp/ragent-backend.pid
#================================================================
set -e

# ---- 补全 PATH（非交互式子进程环境 PATH 可能较窄，导致 docker/java/psql 找不到）----
export PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

# ---- 路径与变量 ----
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WORKSPACE_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
COMPOSE_FILE="$SCRIPT_DIR/resources/docker/ragent-all-in-one.compose.yaml"
DB_SCHEMA="$SCRIPT_DIR/resources/database/schema_pg.sql"
DB_INIT="$SCRIPT_DIR/resources/database/init_data_pg.sql"
JAR_PATH="$SCRIPT_DIR/bootstrap/target/bootstrap-0.0.1-SNAPSHOT.jar"
BACKEND_PID_FILE="/tmp/ragent-backend.pid"
BACKEND_LOG="/tmp/ragent-backend.log"

# 加载工作区本地模型配置（.env.local 不纳入版本控制）。
if [ -f "$WORKSPACE_ROOT/.env.local" ]; then
  set -a
  . "$WORKSPACE_ROOT/.env.local"
  set +a
fi

# ---- Java 环境（优先 homebrew openjdk@21，否则使用 PATH 中的 java）----
if [ -d "/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home" ]; then
  export JAVA_HOME="/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
  export PATH="$JAVA_HOME/bin:$PATH"
fi

log()  { echo -e "\033[0;32m[ragent-dev]\033[0m $1"; }
warn() { echo -e "\033[1;33m[ragent-dev]\033[0m $1"; }

# ---- 若后端已在运行，直接跳过 ----
if lsof -ti tcp:9090 >/dev/null 2>&1; then
  warn "检测到 9090 端口已被占用，后端可能已在运行，跳过启动。"
  exit 0
fi

# ================================================================
# 步骤 1：检查 Docker（用 docker ps 判断守护进程可用性，
#         docker info 在部分版本会因警告返回非 0，不可靠）
#         检测不到 daemon 时自动启动 Docker Desktop 并等待就绪
#         （避免守护进程启动慢导致 npm run dev 直接退出的时序问题）
# ================================================================
ensureDocker() {
  if docker ps >/dev/null 2>&1; then
    return 0
  fi
  warn "Docker 守护进程未就绪，尝试启动 Docker Desktop 并等待..."
  open -a Docker 2>/dev/null || true
  for i in $(seq 1 45); do
    if docker ps >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}
if ! ensureDocker; then
  warn "Docker 守护进程在等待后仍未就绪。请手动打开 Docker Desktop，确认状态栏显示 'Engine running' 后重试 npm run dev。"
  exit 1
fi
log "Docker 正常。"

# ================================================================
# 步骤 2：启动 Docker 依赖服务
# ================================================================
log "启动 Docker 依赖服务 (PostgreSQL, Redis, RocketMQ, RustFS)..."
docker compose -f "$COMPOSE_FILE" up -d

# 等待 PostgreSQL
log "等待 PostgreSQL..."
for i in $(seq 1 30); do
  if docker exec ragent-postgres pg_isready -U postgres >/dev/null 2>&1; then
    log "PostgreSQL 就绪。"
    break
  fi
  sleep 2
  if [ $i -eq 30 ]; then
    warn "PostgreSQL 启动超时！"
    exit 1
  fi
done

# 等待 Redis
log "等待 Redis..."
for i in $(seq 1 15); do
  if docker exec ragent-redis redis-cli -a 123456 ping >/dev/null 2>&1; then
    log "Redis 就绪。"
    break
  fi
  sleep 2
done

# ================================================================
# 步骤 3：初始化数据库（仅首次）
# ================================================================
TABLE_COUNT=$(docker exec ragent-postgres psql -U postgres -d ragent -t -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='t_user';" 2>/dev/null | tr -d '[:space:]')
if [ "$TABLE_COUNT" = "0" ] || [ -z "$TABLE_COUNT" ]; then
  log "首次运行，初始化数据库..."
  docker exec -i ragent-postgres psql -U postgres -d ragent < "$DB_SCHEMA"
  docker exec -i ragent-postgres psql -U postgres -d ragent < "$DB_INIT"
  log "数据库初始化完成。默认账号: admin / admin"
else
  log "数据库已初始化，跳过。"
fi

# ================================================================
# 步骤 4：编译（仅在 jar 不存在时）
# ================================================================
# 确保 Maven 使用阿里云镜像（国内稳定，避免依赖下载抖动）
mkdir -p ~/.m2
if ! grep -q "aliyun-public" ~/.m2/settings.xml 2>/dev/null; then
  cat > ~/.m2/settings.xml <<'XML'
<?xml version="1.0" encoding="UTF-8"?>
<settings xmlns="http://maven.apache.org/SETTINGS/1.0.0"
          xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
          xsi:schemaLocation="http://maven.apache.org/SETTINGS/1.0.0 https://maven.apache.org/xsd/settings-1.0.0.xsd">
  <mirrors>
    <mirror>
      <id>aliyun-public</id>
      <mirrorOf>*</mirrorOf>
      <name>Aliyun Maven Public</name>
      <url>https://maven.aliyun.com/repository/public</url>
    </mirror>
  </mirrors>
</settings>
XML
  log "已写入 Maven 阿里云镜像配置 ~/.m2/settings.xml"
fi

if [ ! -f "$JAR_PATH" ]; then
  log "未检测到后端 jar，首次编译（需要几分钟，请耐心等待）..."
  cd "$SCRIPT_DIR"
  chmod +x mvnw
  # 编译可能因网络抖动失败，最多重试 3 次
  for attempt in 1 2 3; do
    log "编译尝试 $attempt/3 ..."
    if ./mvnw clean package -DskipTests -q 2>&1 | tail -8; then
      if [ -f "$JAR_PATH" ]; then
        log "编译完成。"
        break
      fi
    fi
    warn "第 $attempt 次编译未成功生成 jar，2 秒后重试..."
    sleep 2
    if [ $attempt -eq 3 ]; then
      warn "编译多次失败，请检查网络或构建日志（JAVA_HOME=$JAVA_HOME）。"
      exit 1
    fi
  done
else
  log "检测到已编译 jar，跳过编译，直接启动。"
fi

# ================================================================
# 步骤 5：启动后端
# ================================================================
log "启动后端 (端口 9090)..."
nohup java -jar "$JAR_PATH" --spring.profiles.active=default > "$BACKEND_LOG" 2>&1 &
echo $! > "$BACKEND_PID_FILE"
log "后端已启动，PID: $(cat "$BACKEND_PID_FILE")，日志: $BACKEND_LOG"
log "就绪后可在 http://localhost:5173 使用 admin/admin 登录。"
