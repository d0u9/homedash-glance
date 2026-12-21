FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY . /src
RUN npm run build

FROM golang:1.27.3-bookworm@sha256:dc0963f32053e4bc451d24d87e3892d42d01021b61f093e98eb95c0352bb84b0 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
# .git comes along: Go stamps the commit into the binary, and browsers
# reload when that build id changes.
COPY . .
COPY --from=web /src/web/dist web/dist
RUN git config --global --add safe.directory /src && git status --short && \
    CGO_ENABLED=0 go build -trimpath -o /homedash-glance ./cmd/homedash-glance

FROM gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab
COPY --from=build /homedash-glance /homedash-glance
EXPOSE 8080
ENTRYPOINT ["/homedash-glance"]
CMD ["-config", "/etc/homedash-glance/config.yaml"]
