ARG NODE_IMAGE=node:24.22.1
ARG GO_IMAGE=golang:1.26.11

FROM ${NODE_IMAGE} AS web-builder
WORKDIR /app/web
COPY web/package.json web/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
        npm ci
COPY web/ ./
RUN npm run build

FROM ${GO_IMAGE} AS go-builder
WORKDIR /app
ENV TZ="Asia/Jakarta"
RUN [ ! -f /etc/localtime ] && ln -s /usr/share/zoneinfo/$TZ /etc/localtime; 	\
    echo $TZ > /etc/timezone
RUN --mount=type=cache,target=/var/lib/apt/lists,sharing=locked \
    --mount=type=cache,target=/var/cache/apt,sharing=locked \
    set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends build-essential
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    set -eux; \
    go mod download
COPY cmd/ ./cmd/
COPY internal/ ./internal/
COPY --from=web-builder /app/web/dist ./web/dist
COPY web/static.go ./web/static.go
ARG APP_VERSION=dev
ARG APP_COMMIT=unknown
ARG BUILD_DATE=1992-03-22
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
    set -eux; \
    go test -gcflags="-e" -run=^$ ./...
RUN --mount=type=cache,target=/go/pkg/mod \
    --mount=type=cache,target=/root/.cache/go-build \
        set -eux; \
        CGO_ENABLED=1 \
        GOOS=linux \
        go build \
            -ldflags="-s -w -X cpa-usage-keeper/internal/version.Version=${APP_VERSION} -X 'main.Commit=${APP_COMMIT}' -X 'main.BuildDate=${BUILD_DATE}'" \
            -o /out/cpa-usage-keeper ./cmd/server/main.go

FROM --platform=$BUILDPLATFORM debian:bookworm-slim
ENV TZ="Asia/Jakarta"
SHELL ["/bin/bash", "-c"]
RUN [ ! -f /etc/localtime ] && ln -snf /usr/share/zoneinfo/$TZ /etc/localtime; 	\
    echo $TZ > /etc/timezone
WORKDIR /
RUN set -eux; \
    apt-get update; \
    apt install -y --no-install-recommends \
        ca-certificates \
        tzdata \
        gosu \
        wget; \
	apt-mark showmanual > /savedAptMark.txt
RUN set -eux; \
    useradd -r -s /bin/bash -d /app -m app; \
    mkdir -p /data; \
    chown -R app:app /data
RUN set -eux; \
    apt-mark auto '.*' > /dev/null ;\
    apt-mark manual $(cat /savedAptMark.txt) > /dev/null; \
    apt-get purge -y --auto-remove -o APT::AutoRemove::RecommendsImportant=false; \
    apt-get clean; \
    rm -rf /var/lib/apt/lists/*
COPY --from=go-builder /out/cpa-usage-keeper /app/cpa-usage-keeper
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN set -eux; \
    sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh; \
    chmod +x /usr/local/bin/docker-entrypoint.sh
VOLUME ["/data"]
EXPOSE 8080
# 先去除前缀外围的空格、tab 与换行；路径规范化由就绪路由处理。
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 CMD base_path="${APP_BASE_PATH:-}"; \
    base_path="${base_path#"${base_path%%[![:space:]]*}"}"; \
    base_path="${base_path%"${base_path##*[![:space:]]}"}"; \
    wget -q -O /dev/null "http://127.0.0.1:${APP_PORT:-8080}${base_path}/readyz" || exit 1
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["/app/cpa-usage-keeper"]
