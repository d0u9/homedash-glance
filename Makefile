# Build the frontend, then the binary that embeds it.
.PHONY: build web check

build: web
	go build -o bin/homedash-glance ./cmd/homedash-glance

web:
	cd web && npm ci && npm run build

# Every check that must pass before a commit.
check:
	go vet ./...
	test -z "$$(gofmt -l .)"
	go test -race ./...
	cd web && npm run check
