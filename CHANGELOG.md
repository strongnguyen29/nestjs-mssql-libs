# Changelog

## 2.0.0 — 2026-05-28

### Breaking changes

- **BREAKING:** Remove `@MssqlPool()` property decorator. Use constructor injection of `MssqlService` and call `getPool()`. See `MIGRATION.md` §1.
- **BREAKING:** Remove `OnMssqlPoolInit` interface. Use NestJS's built-in `OnModuleInit` and inject `MssqlService`. See `MIGRATION.md` §2.
- **BREAKING:** Remove `MSSQL_POOL_METADATA` constant (was only used by the decorator).
- **BREAKING:** Drop `@quickts/nestjs-scanner` runtime dependency.
- **BREAKING:** Require Node.js ≥ 22.
- **BREAKING:** Require `@nestjs/common` ^11.0.0 (was ^8).
- **BREAKING:** `mssql` and `reflect-metadata` are now `peerDependencies` — consumers must install them explicitly.
- **BREAKING:** Bump `mssql` peer range to ^11.0.0 (was ^8). Default `options.encrypt` is now `true` upstream; explicitly set `encrypt: false` for local SQL Server without TLS.
- **BREAKING:** `execSP` log format changed from prefixed strings to JSON-structured payloads with 4 phases (`start` / `info` / `done` / `error`). Log aggregators relying on the old format must be reconfigured.

### Features

- `MssqlConfig.contextProvider?: () => Record<string, unknown>` — optional callback to merge outer-system context (`traceId`, `requestId`, `userId`, ...) into every log payload.
- Auto-generated `traceId` (UUID v4 via `crypto.randomUUID()`) on every `execSP` call, included in all phases for correlation. `contextProvider` can override it.
- `execSP` is now generic: `execSP<T>(...): Promise<IProcedureResult<T>>`.
- `execSP` error logs fire **regardless** of `debug` flag — failures are never silenced.
- `execSP` done log includes `durationMs`, `rowsAffected`, `returnValue`, `recordsetCount` — no longer dumps full recordsets (avoids log bloat and PII leakage).

### Fixes

- `getPool()` now throws a clear error when called before `onModuleInit` completes (was returning `null` silently).
- Strict-null typing on internal `pool` field.

### Internal

- Switch test runner from mocha to Jest 29 + ts-jest + `@nestjs/testing`.
- Coverage threshold set to 80% (branches/functions/lines/statements).
- Bump TypeScript to ^5.4 with `strict: true`.
- `target: es2022`.

### Removed

- `src/mssql/mssql.decorators.ts` (file deleted).
- `@quickts/nestjs-scanner` from `dependencies`.

---

## 1.1.1

(Previous releases — see git history.)
