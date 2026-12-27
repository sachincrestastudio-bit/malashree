# Deployment Guide

The application is optimized for containerized environments (Docker/Kubernetes).

## 1. Environment Preparation

Ensure your production environment has the following variables securely injected (see `.env.example`).
**Critical**: Generate a strong cryptographic string for `JWT_SECRET` and NEVER expose it.

### Pidge deliveries

Pidge books new checkout orders automatically when its integration is enabled. Set
`PIDGE_API_URL`, `PIDGE_USERNAME` and `PIDGE_PASSWORD` for the Pidge account, or use the
existing Pidge settings saved in the database. Admins can check booking errors and retry
from **Admin → Orders**.

### Shadowfax deliveries

Set `SHADOWFAX_CLIENT_CODE` and `SHADOWFAX_API_TOKEN` to the matching Hyperlocal Marketplace
credentials. Set `SHADOWFAX_ENV=production` for your live account and arrange production IP
allowlisting with Shadowfax. Staging uses separate credentials.

Give Shadowfax your public HTTPS endpoint `/api/webhooks/shadowfax` and configure the
`x-shadowfax-webhook-secret` header to match your server's `SHADOWFAX_WEBHOOK_SECRET`.
Each kitchen needs a pickup address, coordinates and a 10-digit phone number.

Open **Admin → Orders** to manage existing Shadowfax bookings or dispatch manually.
**Switch to Pidge** cancels an existing Shadowfax booking before pickup and waits for
cancellation confirmation. For an unconfirmed booking, check the order number in Shadowfax.
Use **Verify Shadowfax ID** for a booking you find or **Confirm no booking** if there is none.

[Shadowfax Hyperlocal Marketplace setup](https://developer.shadowfax.in/docs/hyperlocal/marketplace/quickstart)

## 2. Docker Deployment

We provide a multi-stage `Dockerfile` tailored for Next.js standalone mode.

```bash
# Build the image
docker build -t malashree-app .

# Run the container
docker run -p 3000:3000 --env-file .env.production malashree-app
```

## 3. Graceful Shutdown

The custom `server.js` is equipped with `SIGTERM` and `SIGINT` handlers.
When Kubernetes scales down a pod, the server will stop accepting new HTTP/WebSocket connections, finish processing active requests, safely close the MongoDB connection pool, and exit.

## 4. Health Checks

Configure your Load Balancer or Kubernetes Liveness Probe to hit `GET /api/health`.
This endpoint verifies that both the HTTP server is alive and the database connection is healthy.
