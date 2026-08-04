#!/bin/bash
#================================================================
# Ragent 一键启动脚本
# 功能：启动 Docker 依赖服务 → 初始化数据库 → 编译并启动 Java 后端
# 使用：bash ragent-main/start-ragent.sh
#================================================================
set -e

# ---- 路径与变量 ----
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_ROOT="$(dirname "$SCRIPT_DIR")"
COMPOSE_FILE="$SCRIPT_DIR/resources/docker/ragent-all-in-one.compose.yaml"
DB_SCHEMA="$SCRIPT_DIR/resources/database/schema_pg.sql"
DB_INIT="$SCRIPT_DIR/resources/database/init_data_pg.sql"
JAVA_HOME_BREW="/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home"
export JAVA_HOME="$JAVA_HOME_BREW"
export PATH="$JAVA_HOME/bin:$PATH"

# ---- 颜色输出 ----
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'
log()  { echo -e "${GREEN}[ragent]${NC} $1"; }
warn() { echo -e "${YELLOW}[ragent]${NC} $1"; }
info() { echo -e "${CYAN}[ragent]${NC} $1"; }

# ================================================================
# 步骤 1：检查 Docker 是否运行
# ================================================================
log "检查 Docker..."
if ! docker info >/dev/null 2>&1; then
  warn "Docker 未运行！请先启动 Docker Desktop，然后重新执行本脚本。"
  open -a Docker 2>/dev/null || true
  exit 1
fi
info "Docker 正常。"

# ================================================================
# 步骤 2：启动 Docker 依赖服务
# ================================================================
log "启动 Docker 依赖服务 (PostgreSQL, Redis, RocketMQ, RustFS)..."
docker compose -f "$COMPOSE_FILE" up -d

log "等待服务就绪..."
# 等待 PostgreSQL
info "等待 PostgreSQL..."
for i in $(seq 1 30); do
  if docker exec ragent-postgres pg_isready -U postgres >/dev/null 2>&1; then
    info "PostgreSQL 就绪。"
    break
  fi
  sleep 2
  if [ $i -eq 30 ]; then
    warn "PostgreSQL 启动超时！"
    exit 1
  fi
done

# 等待 Redis
info "等待 Redis..."
for i in $(seq 1 15); do
  if docker exec ragent-redis redis-cli -a 123456 ping >/dev/null 2>&1; then
    info "Redis 就绪。"
    break
  fi
  sleep 2
done

# 等待 RocketMQ NameServer
info "等待 RocketMQ..."
for i in $(seq 1 30); do
  if docker exec ragent-rmqnamesrv sh -c 'grep -q "boot success" /home/rocketmq/logs/rocketmqlogs/namesrv.log 2>/dev/null'; then
    info "RocketMQ NameServer 就绪。"
    break
  fi
  sleep 2
done

# 等待 RustFS
info "等待 RustFS..."
for i in $(seq 1 15); do
  if docker exec ragent-rustfs sh -c 'wget -qO- http://localhost:9000/ >/dev/null 2>&1'; then
    info "RustFS 就绪。"
    break
  fi
  sleep 2
done

# ================================================================
# 步骤 3：初始化数据库（仅首次）
# ================================================================
log "检查数据库是否已初始化..."
TABLE_COUNT=$(docker exec ragent-postgres psql -U postgres -d ragent -t -c "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='t_user';" 2>/dev/null | tr -d '[:space:]')

if [ "$TABLE_COUNT" = "0" ] || [ -z "$TABLE_COUNT" ]; then
  log "首次运行，初始化数据库..."
  docker exec -i ragent-postgres psql -U postgres -d ragent < "$DB_SCHEMA"
  docker exec -i ragent-postgres psql -U postgres -d ragent < "$DB_INIT"
  info "数据库初始化完成。默认账号: admin / admin"
else
  info "数据库已初始化，跳过。"
fi

# ================================================================
# 步骤 4：创建 RustFS 桶
# ================================================================
log "检查 RustFS 存储桶..."
for bucket in ragent-sources ragent-assets; do
  if ! docker exec ragent-rustfs sh -c "wget -qO- http://localhost:9000/$bucket 2>/dev/null | grep -q 'ListBucketResult'" 2>/dev/null; then
    info "创建存储桶: $bucket"
    docker exec ragent-rustfs sh -c "wget -q -O /dev/null --method=PUT http://localhost:9000/$bucket" 2>/dev/null || true
  fi
done

# ================================================================
# 步骤 5：编译并启动 Java 后端
# ================================================================
log "编译 Java 后端 (首次编译需要几分钟，请耐心等待)..."
cd "$SCRIPT_DIR"
chmod +x mvnw
./mvnw clean package -DskipTests -q 2>&1 | tail -5

log "启动 Java 后端 (端口 9090)..."
JAR_PATH="$SCRIPT_DIR/bootstrap/target/bootstrap-*.jar"
nohup java -jar "$SCRIPT_DIR/bootstrap/target/bootstrap-0.0.1-SNAPSHOT.jar" \
  --spring.profiles.active=default \
  > /tmp/ragent-backend.log 2>&1 &

BACKEND_PID=$!
info "后端进程 PID: $BACKEND_PID"
info "日志文件: /tmp/ragent-backend.log"

# 等待后端启动
log "等待后端启动..."
for i in $(seq 1 60); do
  if curl -s --noproxy '*' http://localhost:9090/api/ragent/actuator/health 2>/dev/null | grep -q "UP"; then
    log "============================================"
    log "Ragent 后端启动成功！"
    log "  API 地址: http://localhost:9090/api/ragent"
    log "  登录账号: admin / admin"
    log "  后端日志: /tmp/ragent-backend.log"
    log "============================================"
    exit 0
  fi
  # 检查进程是否还活着
  if ! kill -0 $BACKEND_PID 2>/dev/null; then
    warn "后端进程异常退出！请查看日志: /tmp/ragent-backend.log"
    tail -30 /tmp/ragent-backend.log
    exit 1
  fi
  sleep 3
done

warn "后端启动超时（60秒），可能仍在启动中。"
info "请查看日志确认状态: tail -f /tmp/ragent-backend.log"
info "后端就绪后访问: http://localhost:5173 登录 (admin/admin)"
