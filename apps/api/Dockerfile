FROM golang:1.25-alpine AS builder

WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -o /addrpass-api ./cmd/server
# Creates the paid plans in Stripe; run by hand on the server, where the key is.
RUN CGO_ENABLED=0 go build -o /stripe-setup ./cmd/stripe-setup

FROM alpine:3.20
RUN apk --no-cache add ca-certificates
WORKDIR /app
COPY --from=builder /addrpass-api .
COPY --from=builder /stripe-setup .
COPY migrations/ ./migrations/

EXPOSE 8080
CMD ["./addrpass-api"]
