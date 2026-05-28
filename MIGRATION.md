# Migration Guide: 1.x → 2.0

`@strongnguyen/nestjs-mssql@2.0.0` is a breaking release that removes the `@quickts/nestjs-scanner` dependency and aligns with NestJS 11 / Node 22 / mssql 11.

This guide lists every breaking change with before/after code.

---

## 1. `@MssqlPool()` decorator is removed

The decorator relied on runtime provider scanning. Use constructor injection of `MssqlService` instead.

**Before (1.x):**

```ts
import { Injectable } from '@nestjs/common';
import { MssqlPool } from '@strongnguyen/nestjs-mssql';
import { ConnectionPool } from 'mssql';

@Injectable()
export class MyService {
  @MssqlPool() private pool: ConnectionPool;

  async query() {
    return this.pool.query('SELECT 1');
  }
}
```

**After (2.0):**

```ts
import { Injectable } from '@nestjs/common';
import { MssqlService } from '@strongnguyen/nestjs-mssql';

@Injectable()
export class MyService {
  constructor(private readonly mssql: MssqlService) {}

  async query() {
    return this.mssql.getPool().query('SELECT 1');
  }
}
```

---

## 2. `OnMssqlPoolInit` interface is removed

The custom lifecycle hook ran via scanner. Use NestJS's built-in `OnModuleInit` — Nest guarantees `MssqlService.onModuleInit` (which connects the pool) runs before your service's `onModuleInit` since you depend on it.

**Before (1.x):**

```ts
import { Injectable } from '@nestjs/common';
import { OnMssqlPoolInit } from '@strongnguyen/nestjs-mssql';
import { ConnectionPool } from 'mssql';

@Injectable()
export class MyService implements OnMssqlPoolInit {
  async onMssqlPoolInit(pool: ConnectionPool) {
    // setup that needs pool
  }
}
```

**After (2.0):**

```ts
import { Injectable, OnModuleInit } from '@nestjs/common';
import { MssqlService } from '@strongnguyen/nestjs-mssql';

@Injectable()
export class MyService implements OnModuleInit {
  constructor(private readonly mssql: MssqlService) {}

  async onModuleInit() {
    const pool = this.mssql.getPool();
    // setup that needs pool
  }
}
```

---

## 3. Environment requirements

| | 1.x | 2.0 |
|---|---|---|
| Node.js | `>=14` (de-facto) | **`>=22`** |
| `@nestjs/common` | `^8` | **`^11`** |
| `mssql` | `^8` (bundled) | **`^11`** (peerDependency — install yourself) |
| `reflect-metadata` | not declared | **`^0.2.0`** (peerDependency — install yourself) |

```bash
# After upgrading
npm install @strongnguyen/nestjs-mssql@2 mssql@11 reflect-metadata
npm install -D @types/mssql@9
```

---

## 4. `mssql` 11 default encryption changed

`mssql@11` defaults `options.encrypt` to `true`. Local SQL Server installs without TLS certs will now fail to connect with `self signed certificate in certificate chain`.

Set `encrypt` explicitly for dev environments:

```ts
options: {
  encrypt: false,
  trustServerCertificate: true,
}
```

---

## 5. New (opt-in) — `contextProvider` for trace correlation

`execSP` now always emits JSON-structured logs with an auto-generated `traceId` (UUID v4) per call. To merge outer-system context (HTTP request ID, user ID, OTel trace, ...) into log payloads, configure `contextProvider`:

```ts
import { AsyncLocalStorage } from 'node:async_hooks';

export const requestContext = new AsyncLocalStorage<Record<string, unknown>>();

MssqlModule.register({
  ...,
  contextProvider: () => requestContext.getStore() ?? {},
});
```

See `README.md` for the full example. **Existing users do not need to change anything** — the default behavior just adds a `traceId` field to logs.

---

## Cannot migrate yet?

Pin to the last 1.x release:

```bash
npm install @strongnguyen/nestjs-mssql@~1.1.0
```

Note: 1.x is **EOL** as of 2.0.0 release. No further security or bug fixes will be backported.
