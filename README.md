# Krikbuzz Live API

Dedicated Node.js backend for Krikbuzz Live.

## Responsibilities

- Exact REST contract required by the evaluation
- Socket.IO realtime hub and reconnect replay
- PostgreSQL persistence through Prisma
- Redis Pub/Sub for multi-instance fan-out
- Authentication, predictions, chat and grounded AI features

## Architecture

- Node.js + Express + TypeScript
- Socket.IO
- PostgreSQL + Prisma
- Redis
- Zod validation

## Development status

Phase 0: backend foundation. The repository is being initialized; no endpoint or test is considered complete until it is implemented and executed.

## Planned first milestone

```http
GET /api/health
```

Expected response:

```json
{ "status": "ok" }
```
