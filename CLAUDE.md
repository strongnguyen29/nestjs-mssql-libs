# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

`@strongnguyen/nestjs-mssql` is a NestJS DynamicModule wrapper around the [`mssql`](https://www.npmjs.com/package/mssql) driver. It is a library (not an application): the build output `dist/` is what gets published to npm, and the package only exposes what is re-exported from [src/index.ts](src/index.ts).

## Commands

```bash
# Build to dist/ (also performs `rimraf dist` first)
npm run build

# Run mocha tests (expects spec files under ./test/*.ts — none exist in the repo currently)
npm test

# Run a single test file
npx mocha -r tsconfig-paths/register -r ts-node/register --recursive -R spec test/<name>.ts
```

Note: `npm start` / `npm run start:dev` execute `src/index.ts` directly, but `index.ts` only re-exports module classes — there is no runnable entrypoint. These scripts exist as boilerplate; do not rely on them.

## Architecture

The library is intentionally small (six files under [src/mssql/](src/mssql/)). Future changes almost always touch the interaction between these pieces, so understand them as a unit:

### Module wiring ([mssql.module.ts](src/mssql/mssql.module.ts))

`MssqlModule` exposes two static factories — both produce a `DynamicModule` that provides `MssqlService` and exports it:

- `register(options)` — synchronous config; wraps options via [createOptionProvider](src/mssql/mssql.provider.ts) under the `MSSQL_POOL_OPTIONS` token.
- `registerAsync(options)` — accepts `useFactory` / `useClass` / `useExisting` (standard NestJS async-options pattern). The class form constructs an `MssqlOptionFactory` that yields a `MssqlConfig`.

Both imports `ScannerModule.forRoot(false)` from [`@quickts/nestjs-scanner`](https://www.npmjs.com/package/@quickts/nestjs-scanner) — this is required because of the decorator-driven pool injection described below.

### Pool lifecycle ([mssql.service.ts](src/mssql/mssql.service.ts))

`MssqlService` implements `OnModuleInit` / `OnModuleDestroy`. On init it:
1. Creates and connects a `mssql.ConnectionPool` from the injected `MssqlConfig`.
2. Uses `ScannerService.scanProviderPropertyMetadates(MSSQL_POOL_METADATA, ...)` to walk every provider in the application, find properties marked with `@MssqlPool()`, and assign the live `ConnectionPool` instance into them.
3. Uses `ScannerService.scanProvider(...)` to call `onMssqlPoolInit(pool)` on every provider that implements the `OnMssqlPoolInit` interface.

This is the load-bearing pattern of the library — `@MssqlPool()` (in [mssql.decorators.ts](src/mssql/mssql.decorators.ts)) only stamps `MSSQL_POOL_METADATA` onto the property; the actual assignment happens during `onModuleInit`. As a consequence, **fields decorated with `@MssqlPool()` are `null` until NestJS finishes initializing all modules** — do not access them in constructors. The intended hook for pool-dependent setup is `OnMssqlPoolInit` (see [mssql.interface.ts](src/mssql/mssql.interface.ts)).

### Public API surface

What ships to consumers is determined entirely by [src/index.ts](src/index.ts):
- `MssqlModule` (the two factories above)
- `MssqlConfig` / `MssqlOptionFactory` / `MssqlModuleAsyncOptions` / `MssqlRequestInput` / `MssqlRequestOutput` / `OnMssqlPoolInit` interfaces
- `@MssqlPool()` decorator
- `MssqlService` (with `getPool()` and `execSP(spName, inputs?, outputs?)`)

If you add a new export, add it to `src/index.ts` or it will not be visible to library consumers.

### `MssqlConfig`

`MssqlConfig extends config` from the `mssql` driver, plus a single `debug?: boolean` flag. When `debug` is true, `execSP` subscribes to the request's `info` event and logs both the input DTO and the result. Treat this flag as the canonical place for verbose logging — do not add ad-hoc `console.log` / `logger.debug` calls outside this gate.

## Conventions for changes in this repo

- The library targets `@nestjs/common ^8` and `mssql ^8` (per [package.json](package.json)). Bumping either is a breaking change for downstream — call it out explicitly.
- `tsconfig.json` excludes `node_modules` and `test`. The build emits `.d.ts` declarations alongside `.js` into `dist/`; do not commit `dist/`.
- There is no linter and no test suite checked in. When adding tests, mirror the script in [package.json](package.json) (`mocha` + `ts-node` + `tsconfig-paths`) and place files under `test/*.ts`.
