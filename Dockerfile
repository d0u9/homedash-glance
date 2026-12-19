FROM node:26-bookworm-slim AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY . /src
RUN npm run build

FROM golang:1.27.3-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
# .git comes along: Go stamps the commit into the binary, and browsers
# reload when that build id changes.
COPY . .
COPY --from=web /src/web/dist web/dist
RUN git config --global --add safe.directory /src && git status --short && \
    CGO_ENABLED=0 go build -trimpath -o /homedash-glance ./cmd/homedash-glance

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /homedash-glance /homedash-glance
EXPOSE 8080
ENTRYPOINT ["/homedash-glance"]
CMD ["-config", "/etc/homedash-glance/config.yaml"]
