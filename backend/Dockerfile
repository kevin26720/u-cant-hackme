FROM golang:1.27-alpine AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/server ./cmd/server

FROM alpine:3.20
RUN apk add --no-cache easy-rsa openssl ca-certificates tzdata \
    && ln -s /usr/share/easy-rsa/easyrsa /usr/local/bin/easyrsa
WORKDIR /app
COPY --from=builder /out/server /app/server
EXPOSE 4000
CMD ["/app/server"]
