# NestJS 11 Upgrade & Scanner Removal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `@strongnguyen/nestjs-mssql@2.0.0` — remove `@quickts/nestjs-scanner` dependency along with `@MssqlPool()` / `OnMssqlPoolInit`, upgrade to NestJS 11 / Node 22 / mssql 11 / TypeScript 5, fix peerDependencies, replace mocha with Jest (≥80% coverage), and add JSON-structured logging with auto `traceId` (UUID v4) plus optional `contextProvider` hook.

**Architecture:** Library stays a thin DynamicModule wrapper around `mssql`. `MssqlService` no longer needs scanner — `onModuleInit` only creates and connects the pool. `execSP` gains structured logging (4 phases: `start`/`info`/`done`/`error`) with auto-generated `traceId` per call; `contextProvider` callback merges extra fields. All tests use Jest with `mssql` module mocked at the boundary.

**Tech Stack:** TypeScript 5.4, NestJS 11, Node 22, mssql 11, Jest 29 + ts-jest + `@nestjs/testing`, `crypto.randomUUID()` (Node built-in).

**Reference spec:** [docs/superpowers/specs/2026-05-28-nestjs11-upgrade-and-scanner-removal-design.md](../specs/2026-05-28-nestjs11-upgrade-and-scanner-removal-design.md)

---

## File structure plan

### Files to create

| File | Purpose |
|------|---------|
| `jest.config.ts` | Jest config (ts-jest preset, coverage threshold 80%) |
| `test/helpers/mock-mssql.ts` | Factory for mock `ConnectionPool` / `Request` |
| `test/mssql.service.spec.ts` | Unit tests for `MssqlService` (lifecycle, execSP, logging) |
| `test/mssql.module.spec.ts` | Unit tests for `register` / `registerAsync` |
| `MIGRATION.md` | 1.x → 2.0 migration guide for consumers |
| `CHANGELOG.md` | Release notes with `BREAKING:` prefix |

### Files to modify

| File | What changes |
|------|--------------|
| `package.json` | Bump version to 2.0.0, restructure deps (peerDeps), engines.node ≥22, switch test runner to Jest, drop scanner |
| `tsconfig.json` | `target: es2022`, `strict: true`, `esModuleInterop: true`, `skipLibCheck: true` |
| `README.md` | Drop `@MssqlPool()` example, add `contextProvider` example, note `encrypt` default change |
| `src/index.ts` | Drop exports for `MssqlPool`, `OnMssqlPoolInit`, `MSSQL_POOL_METADATA` |
| `src/mssql/mssql.module.ts` | Drop `ScannerModule.forRoot(false)` from imports |
| `src/mssql/mssql.service.ts` | Drop `ScannerService` constructor dep + scan blocks; fix `Promise` import; strict-null pool; new logging skeleton |
| `src/mssql/mssql.interface.ts` | Drop `OnMssqlPoolInit`; add `contextProvider?` to `MssqlConfig` |
| `src/mssql/mssql.constants.ts` | Drop `MSSQL_POOL_METADATA` |

### Files to delete

| File | Why |
|------|-----|
| `src/mssql/mssql.decorators.ts` | `@MssqlPool()` decorator removed entirely |

---

## Phase 1: Toolchain & dependency upgrade

### Task 1: Rewrite `package.json` for v2.0.0 dependency layout

**Files:**
- Modify: `package.json`

- [ ] **Step 1: Replace `package.json` content**

Open `package.json` and replace the whole file with:

```json
{
  "name": "@strongnguyen/nestjs-mssql",
  "version": "2.0.0",
  "description": "Connection module for MSSQL with NestJS",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "engines": {
    "node": ">=22.0.0"
  },
  "scripts": {
    "clean": "rimraf dist",
    "build": "rimraf dist && tsc -p tsconfig.json",
    "test": "jest",
    "test:watch": "jest --watch",
    "test:cov": "jest --coverage"
  },
  "keywords": [
    "nestjs",
    "mssql",
    "sqlserver"
  ],
  "author": "strongnguyen",
  "license": "MIT",
  "peerDependencies": {
    "@nestjs/common": "^11.0.0",
    "mssql": "^11.0.0",
    "reflect-metadata": "^0.2.0"
  },
  "devDependencies": {
    "@nestjs/common": "^11.0.0",
    "@nestjs/core": "^11.0.0",
    "@nestjs/platform-express": "^11.0.0",
    "@nestjs/testing": "^11.0.0",
    "@types/jest": "^29.5.12",
    "@types/mssql": "^9.1.5",
    "@types/node": "^22.0.0",
    "jest": "^29.7.0",
    "mssql": "^11.0.0",
    "reflect-metadata": "^0.2.2",
    "rimraf": "^5.0.5",
    "rxjs": "^7.8.1",
    "ts-jest": "^29.1.2",
    "ts-node": "^10.9.2",
    "tsconfig-paths": "^4.2.0",
    "typescript": "^5.4.5"
  },
  "dependencies": {},
  "files": [
    "dist",
    "README.md",
    "MIGRATION.md",
    "CHANGELOG.md",
    "LICENSE"
  ],
  "repository": {
    "type": "git",
    "url": "git+https://github.com/strongnguyen29/nestjs-mssql-libs.git"
  }
}
```

- [ ] **Step 2: Install dependencies**

Run:
```bash
npm install
```

Expected: install succeeds; `package-lock.json` regenerated. Do **not** be alarmed about peer warnings — peerDependencies are also in devDependencies for local builds.

- [ ] **Step 3: Verify clean install**

Run:
```bash
npm ls @quickts/nestjs-scanner
```

Expected: `(empty)` — scanner package no longer present.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json
git commit -m "chore: bump deps to NestJS 11, Node 22, mssql 11, TS 5; switch to Jest"
```

---

### Task 2: Rewrite `tsconfig.json` for strict mode + es2022 target

**Files:**
- Modify: `tsconfig.json`

- [ ] **Step 1: Replace `tsconfig.json` content**

Open `tsconfig.json` and replace with:

```json
{
  "compilerOptions": {
    "module": "commonjs",
    "target": "es2022",
    "lib": ["es2022"],
    "declaration": true,
    "removeComments": true,
    "emitDecoratorMetadata": true,
    "experimentalDecorators": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "strict": true,
    "strictNullChecks": true,
    "noImplicitAny": true,
    "sourceMap": true,
    "outDir": "./dist",
    "baseUrl": "./"
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "test"]
}
```

- [ ] **Step 2: Run build to surface type errors**

Run:
```bash
npm run build
```

Expected: **build will fail** with errors like:
- `src/mssql/mssql.service.ts`: `Module '"mssql"' has no exported member 'Promise'`
- `src/mssql/mssql.service.ts`: `Type 'null' is not assignable to type 'ConnectionPool'`
- `src/mssql/mssql.service.ts`: `Cannot find module '@quickts/nestjs-scanner'`

These are expected — fixed in Phase 2. Do **not** fix them in this task.

- [ ] **Step 3: Commit**

```bash
git add tsconfig.json
git commit -m "chore: tighten tsconfig (strict mode, es2022 target, esModuleInterop)"
```

---

### Task 3: Create `jest.config.ts`

**Files:**
- Create: `jest.config.ts`

- [ ] **Step 1: Create `jest.config.ts` at repo root**

```ts
import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: '.',
  testMatch: ['<rootDir>/test/**/*.spec.ts'],
  moduleFileExtensions: ['ts', 'js', 'json'],
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/index.ts',
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  coverageThreshold: {
    global: {
      branches: 80,
      functions: 80,
      lines: 80,
      statements: 80,
    },
  },
  clearMocks: true,
  resetMocks: false,
  restoreMocks: true,
};

export default config;
```

- [ ] **Step 2: Verify Jest can boot**

Run:
```bash
npx jest --listTests
```

Expected: exits cleanly with empty list (no test files exist yet) — no config errors.

- [ ] **Step 3: Commit**

```bash
git add jest.config.ts
git commit -m "chore: add jest config with ts-jest preset and 80% coverage threshold"
```

---

## Phase 2: Fix build (surface upgrade fallout)

### Task 4: Fix `Promise` import + strict-null `pool` in `MssqlService`

**Files:**
- Modify: `src/mssql/mssql.service.ts`

- [ ] **Step 1: Fix imports at top of file**

Open `src/mssql/mssql.service.ts`. Change line 4 from:

```ts
import {ConnectionPool, config, Promise, IProcedureResult} from "mssql";
```

to:

```ts
import { ConnectionPool, IProcedureResult } from "mssql";
```

(Note: `Promise` removed because mssql 10+ doesn't export it. `config` removed because it's unused at runtime — only `MssqlConfig` interface from `./mssql.interface` uses it as a type.)

- [ ] **Step 2: Fix `pool` field type to allow `null`**

Change line 11 from:

```ts
private pool: ConnectionPool = null;
```

to:

```ts
private pool: ConnectionPool | null = null;
```

- [ ] **Step 3: Fix `onModuleDestroy` null assignment**

The existing code at lines 34-39:

```ts
async onModuleDestroy() {
    if (this.pool) {
        await this.pool.close();
        this.pool = null;
    }
}
```

is now type-safe — no change needed. Verify it compiles.

- [ ] **Step 4: Fix `getPool()` return type**

Currently:

```ts
getPool() : ConnectionPool {
    return this.pool;
}
```

After enabling strict null, this fails because `this.pool` is `ConnectionPool | null`. Change to:

```ts
getPool(): ConnectionPool {
    if (!this.pool) {
        throw new Error('MssqlService: pool not initialized. Call this after onModuleInit completes.');
    }
    return this.pool;
}
```

- [ ] **Step 5: Re-run build**

Run:
```bash
npm run build
```

Expected: still fails — but only with `Cannot find module '@quickts/nestjs-scanner'`. The mssql/strict errors should be gone.

- [ ] **Step 6: Commit**

```bash
git add src/mssql/mssql.service.ts
git commit -m "fix: drop removed mssql Promise import, type pool nullable, guard getPool"
```

---

## Phase 3: Remove scanner machinery

### Task 5: Strip `ScannerService` from `MssqlService`

**Files:**
- Modify: `src/mssql/mssql.service.ts`

- [ ] **Step 1: Remove scanner import**

In `src/mssql/mssql.service.ts`, delete this line:

```ts
import { ScannerService } from "@quickts/nestjs-scanner";
```

- [ ] **Step 2: Remove `MSSQL_POOL_METADATA` from constants import**

Change:

```ts
import { MSSQL_POOL_OPTIONS, MSSQL_POOL_METADATA } from "./mssql.constants";
```

to:

```ts
import { MSSQL_POOL_OPTIONS } from "./mssql.constants";
```

- [ ] **Step 3: Simplify constructor**

Change:

```ts
constructor(
    @Inject(MSSQL_POOL_OPTIONS) private readonly options: MssqlConfig,
    private readonly scannerService: ScannerService
) {}
```

to:

```ts
constructor(
    @Inject(MSSQL_POOL_OPTIONS) private readonly options: MssqlConfig,
) {}
```

- [ ] **Step 4: Strip scan blocks from `onModuleInit`**

Replace the entire `onModuleInit` body (currently lines 17-32):

```ts
async onModuleInit() {
    this.pool = new ConnectionPool(this.options);
    await this.pool.connect();
    this.pool.on("error", err => {
        this.logger.error(err);
    });
    await this.scannerService.scanProviderPropertyMetadates(MSSQL_POOL_METADATA, async (instance: any, propertyKey: string) => {
        instance[propertyKey] = this.pool;
    });

    await this.scannerService.scanProvider(async instance => {
        if (instance["onMssqlPoolInit"]) {
            await instance["onMssqlPoolInit"](this.pool);
        }
    });
}
```

with:

```ts
async onModuleInit() {
    this.pool = new ConnectionPool(this.options);
    await this.pool.connect();
    this.pool.on('error', err => this.logger.error(err));
}
```

- [ ] **Step 5: Run build to confirm**

Run:
```bash
npm run build
```

Expected: build succeeds. No more scanner errors. `dist/` produced.

- [ ] **Step 6: Commit**

```bash
git add src/mssql/mssql.service.ts
git commit -m "refactor: remove ScannerService dependency from MssqlService"
```

---

### Task 6: Strip `ScannerModule` from `MssqlModule`

**Files:**
- Modify: `src/mssql/mssql.module.ts`

- [ ] **Step 1: Remove scanner import**

Delete this line:

```ts
import { ScannerModule } from "@quickts/nestjs-scanner";
```

- [ ] **Step 2: Update `register` to drop scanner from imports**

Change:

```ts
static register(options: MssqlConfig): DynamicModule {
    const optionProvider = createOptionProvider(options);
    return {
        module: MssqlModule,
        imports: [ScannerModule.forRoot(false)],
        providers: [optionProvider, MssqlService],
        exports: [MssqlService]
    };
}
```

to:

```ts
static register(options: MssqlConfig): DynamicModule {
    const optionProvider = createOptionProvider(options);
    return {
        module: MssqlModule,
        providers: [optionProvider, MssqlService],
        exports: [MssqlService],
    };
}
```

- [ ] **Step 3: Update `registerAsync` to drop scanner from imports**

Change:

```ts
static registerAsync(options: MssqlModuleAsyncOptions): DynamicModule {

    let imports = options.imports ? [...options.imports] : []
    imports.push(ScannerModule.forRoot(false))

    return {
        module: MssqlModule,
        imports: imports,
        providers: [...this.createAsyncProviders(options), MssqlService],
        exports: [MssqlService]
    };
}
```

to:

```ts
static registerAsync(options: MssqlModuleAsyncOptions): DynamicModule {
    return {
        module: MssqlModule,
        imports: options.imports ?? [],
        providers: [...this.createAsyncProviders(options), MssqlService],
        exports: [MssqlService],
    };
}
```

- [ ] **Step 4: Verify build**

Run:
```bash
npm run build
```

Expected: success.

- [ ] **Step 5: Commit**

```bash
git add src/mssql/mssql.module.ts
git commit -m "refactor: remove ScannerModule import from MssqlModule"
```

---

### Task 7: Delete decorator, interface field, and metadata constant

**Files:**
- Delete: `src/mssql/mssql.decorators.ts`
- Modify: `src/mssql/mssql.interface.ts`
- Modify: `src/mssql/mssql.constants.ts`
- Modify: `src/index.ts`

- [ ] **Step 1: Delete decorator file**

```bash
rm src/mssql/mssql.decorators.ts
```

(On PowerShell: `Remove-Item src/mssql/mssql.decorators.ts`)

- [ ] **Step 2: Strip `MSSQL_POOL_METADATA` from constants**

Replace `src/mssql/mssql.constants.ts` content with:

```ts
export const MSSQL_POOL_OPTIONS = 'MSSQL_POOL_OPTIONS';
```

- [ ] **Step 3: Strip `OnMssqlPoolInit` from interface**

Open `src/mssql/mssql.interface.ts` and delete this block (currently lines 4-6):

```ts
export interface OnMssqlPoolInit {
    onMssqlPoolInit(pool: ConnectionPool): any;
}
```

Also remove the `ConnectionPool` import if no longer used in the file. Check imports — `ConnectionPool` is only used by `OnMssqlPoolInit`. Update the import line:

```ts
import {config, ConnectionPool, ISqlType} from "mssql";
```

to:

```ts
import { config, ISqlType } from "mssql";
```

- [ ] **Step 4: Strip decorator export from `src/index.ts`**

Replace `src/index.ts` content with:

```ts
export * from "./mssql/mssql.module";
export * from "./mssql/mssql.interface";
export * from "./mssql/mssql.service";
```

(Removed `export * from "./mssql/mssql.decorators";`.)

- [ ] **Step 5: Verify build**

Run:
```bash
npm run build
```

Expected: success. Confirm no compile errors after deletion.

- [ ] **Step 6: Search codebase for any leftover references**

Run:
```bash
grep -r "MssqlPool\|OnMssqlPoolInit\|MSSQL_POOL_METADATA\|nestjs-scanner" src/
```

Expected: no matches.

- [ ] **Step 7: Commit**

```bash
git add -A src/
git commit -m "refactor: delete @MssqlPool decorator, OnMssqlPoolInit, MSSQL_POOL_METADATA"
```

---

## Phase 4: Test infrastructure

### Task 8: Create mock helper for `mssql` module

**Files:**
- Create: `test/helpers/mock-mssql.ts`

- [ ] **Step 1: Create directory and file**

```bash
mkdir -p test/helpers
```

(PowerShell: `New-Item -ItemType Directory -Force test/helpers`)

- [ ] **Step 2: Write `test/helpers/mock-mssql.ts`**

```ts
import type { ConnectionPool, IProcedureResult, Request } from 'mssql';

export type MockPool = jest.Mocked<Pick<ConnectionPool, 'connect' | 'close' | 'on'>> & {
  _eventHandlers: Record<string, ((arg: unknown) => void)[]>;
};

export type MockRequest = jest.Mocked<Pick<Request, 'input' | 'output' | 'on' | 'execute'>> & {
  _eventHandlers: Record<string, ((arg: unknown) => void)[]>;
};

export const createMockPool = (): MockPool => {
  const handlers: Record<string, ((arg: unknown) => void)[]> = {};
  return {
    _eventHandlers: handlers,
    connect: jest.fn().mockResolvedValue(undefined),
    close: jest.fn().mockResolvedValue(undefined),
    on: jest.fn((event: string, fn: (arg: unknown) => void) => {
      (handlers[event] ??= []).push(fn);
    }),
  } as unknown as MockPool;
};

export const createMockRequest = (
  resultOverride?: Partial<IProcedureResult<unknown>>,
): MockRequest => {
  const handlers: Record<string, ((arg: unknown) => void)[]> = {};
  const defaultResult: IProcedureResult<unknown> = {
    recordsets: [[{ id: 1 }]] as never,
    recordset: [{ id: 1 }] as never,
    output: {},
    rowsAffected: [1],
    returnValue: 0,
  };
  const req: MockRequest = {
    _eventHandlers: handlers,
    input: jest.fn().mockReturnThis(),
    output: jest.fn().mockReturnThis(),
    on: jest.fn((event: string, fn: (arg: unknown) => void) => {
      (handlers[event] ??= []).push(fn);
      return req;
    }),
    execute: jest.fn().mockResolvedValue({ ...defaultResult, ...resultOverride }),
  } as unknown as MockRequest;
  return req;
};

/** Trigger a mock event handler — useful for testing `info` event subscription */
export const emitMockEvent = (
  target: MockPool | MockRequest,
  event: string,
  payload: unknown,
): void => {
  (target._eventHandlers[event] ?? []).forEach(fn => fn(payload));
};
```

- [ ] **Step 3: Verify ts-jest can compile it**

Create a temporary smoke test to confirm types resolve:

```bash
echo "import {} from './test/helpers/mock-mssql';" > test/_smoke.spec.ts
npx jest test/_smoke.spec.ts --passWithNoTests
rm test/_smoke.spec.ts
```

Expected: exits 0 (smoke file compiles).

- [ ] **Step 4: Commit**

```bash
git add test/helpers/mock-mssql.ts
git commit -m "test: add mock helper for mssql ConnectionPool and Request"
```

---

## Phase 5: Lock current behavior with tests (before adding new features)

### Task 9: Test `MssqlModule.register` synchronous wiring

**Files:**
- Create: `test/mssql.module.spec.ts`

- [ ] **Step 1: Write the failing tests**

Create `test/mssql.module.spec.ts`:

```ts
import { Test } from '@nestjs/testing';
import { MssqlModule } from '../src/mssql/mssql.module';
import { MssqlService } from '../src/mssql/mssql.service';
import { MSSQL_POOL_OPTIONS } from '../src/mssql/mssql.constants';
import { createMockPool, createMockRequest } from './helpers/mock-mssql';

jest.mock('mssql', () => {
  const actual = jest.requireActual('mssql');
  return {
    ...actual,
    ConnectionPool: jest.fn(),
    Request: jest.fn(),
  };
});

import * as sql from 'mssql';

describe('MssqlModule', () => {
  const ConnectionPoolMock = sql.ConnectionPool as unknown as jest.Mock;
  const RequestMock = sql.Request as unknown as jest.Mock;

  beforeEach(() => {
    ConnectionPoolMock.mockImplementation(() => createMockPool());
    RequestMock.mockImplementation(() => createMockRequest());
  });

  describe('register', () => {
    it('provides MSSQL_POOL_OPTIONS with the passed options', async () => {
      const options = { server: 'localhost', database: 'test', user: 'u', password: 'p' };
      const moduleRef = await Test.createTestingModule({
        imports: [MssqlModule.register(options)],
      }).compile();

      expect(moduleRef.get(MSSQL_POOL_OPTIONS)).toEqual(options);
    });

    it('exports MssqlService', async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [MssqlModule.register({ server: 'localhost', database: 'test' } as never)],
      }).compile();

      const svc = moduleRef.get(MssqlService);
      expect(svc).toBeInstanceOf(MssqlService);
    });
  });
});
```

- [ ] **Step 2: Run tests to verify they fail in a meaningful way**

Run:
```bash
npx jest test/mssql.module.spec.ts
```

Expected: tests should **pass** since `register` already provides the options. If they fail, debug before continuing.

- [ ] **Step 3: Commit**

```bash
git add test/mssql.module.spec.ts
git commit -m "test: cover MssqlModule.register synchronous wiring"
```

---

### Task 10: Test `MssqlModule.registerAsync` (factory / class / existing)

**Files:**
- Modify: `test/mssql.module.spec.ts`

- [ ] **Step 1: Append `registerAsync` tests**

Add this `describe` block at the bottom of `test/mssql.module.spec.ts` (before the closing `});` of the outer describe):

```ts
  describe('registerAsync', () => {
    const fakeOptions = { server: 'h', database: 'd' } as never;

    it('useFactory resolves options into MSSQL_POOL_OPTIONS', async () => {
      const factory = jest.fn().mockResolvedValue(fakeOptions);
      const moduleRef = await Test.createTestingModule({
        imports: [MssqlModule.registerAsync({ useFactory: factory })],
      }).compile();

      expect(factory).toHaveBeenCalledTimes(1);
      expect(moduleRef.get(MSSQL_POOL_OPTIONS)).toEqual(fakeOptions);
    });

    it('useClass instantiates factory and calls createMssqlConnectOptions', async () => {
      class ConfigFactory {
        createMssqlConnectOptions = jest.fn().mockResolvedValue(fakeOptions);
      }
      const moduleRef = await Test.createTestingModule({
        imports: [MssqlModule.registerAsync({ useClass: ConfigFactory })],
      }).compile();

      const factoryInstance = moduleRef.get(ConfigFactory);
      expect(factoryInstance.createMssqlConnectOptions).toHaveBeenCalledTimes(1);
      expect(moduleRef.get(MSSQL_POOL_OPTIONS)).toEqual(fakeOptions);
    });

    it('useExisting reuses provided instance without re-instantiating', async () => {
      class ConfigFactory {
        createMssqlConnectOptions = jest.fn().mockResolvedValue(fakeOptions);
      }
      const instance = new ConfigFactory();
      const moduleRef = await Test.createTestingModule({
        providers: [{ provide: ConfigFactory, useValue: instance }],
        imports: [MssqlModule.registerAsync({ useExisting: ConfigFactory })],
      }).compile();

      expect(instance.createMssqlConnectOptions).toHaveBeenCalledTimes(1);
      expect(moduleRef.get(MSSQL_POOL_OPTIONS)).toEqual(fakeOptions);
    });

    it('passes through provided imports without adding scanner', async () => {
      // Verifies no ScannerModule sneaks in
      const factory = jest.fn().mockResolvedValue(fakeOptions);
      const dyn = MssqlModule.registerAsync({ useFactory: factory });
      const importNames = (dyn.imports ?? []).map((m: any) => m?.name ?? m?.module?.name ?? 'unknown');
      expect(importNames).not.toContain('ScannerModule');
    });
  });
```

- [ ] **Step 2: Run the new tests**

Run:
```bash
npx jest test/mssql.module.spec.ts
```

Expected: all 6 tests pass.

- [ ] **Step 3: Commit**

```bash
git add test/mssql.module.spec.ts
git commit -m "test: cover MssqlModule.registerAsync (factory/class/existing) and absence of scanner"
```

---

### Task 11: Test `MssqlService` lifecycle (`onModuleInit` / `onModuleDestroy`)

**Files:**
- Create: `test/mssql.service.spec.ts`

- [ ] **Step 1: Create the spec file with mock setup + lifecycle tests**

Create `test/mssql.service.spec.ts`:

```ts
import { Test } from '@nestjs/testing';
import { MssqlService } from '../src/mssql/mssql.service';
import { MSSQL_POOL_OPTIONS } from '../src/mssql/mssql.constants';
import type { MssqlConfig } from '../src/mssql/mssql.interface';
import { createMockPool, createMockRequest, MockPool, MockRequest } from './helpers/mock-mssql';

jest.mock('mssql', () => {
  const actual = jest.requireActual('mssql');
  return {
    ...actual,
    ConnectionPool: jest.fn(),
    Request: jest.fn(),
  };
});

import * as sql from 'mssql';

const ConnectionPoolMock = sql.ConnectionPool as unknown as jest.Mock;
const RequestMock = sql.Request as unknown as jest.Mock;

const bootService = async (options: Partial<MssqlConfig> = {}): Promise<{
  service: MssqlService;
  pool: MockPool;
  request: MockRequest;
}> => {
  const pool = createMockPool();
  const request = createMockRequest();
  ConnectionPoolMock.mockImplementationOnce(() => pool);
  RequestMock.mockImplementation(() => request);

  const moduleRef = await Test.createTestingModule({
    providers: [
      MssqlService,
      { provide: MSSQL_POOL_OPTIONS, useValue: { server: 'h', database: 'd', ...options } },
    ],
  }).compile();

  const service = moduleRef.get(MssqlService);
  await service.onModuleInit();
  return { service, pool, request };
};

describe('MssqlService — lifecycle', () => {
  it('onModuleInit creates pool with provided options and connects', async () => {
    const options = { server: 'sql.example.com', database: 'app' };
    const { pool } = await bootService(options);
    expect(ConnectionPoolMock).toHaveBeenCalledWith(expect.objectContaining(options));
    expect(pool.connect).toHaveBeenCalledTimes(1);
  });

  it('onModuleInit registers an error handler on the pool', async () => {
    const { pool } = await bootService();
    expect(pool.on).toHaveBeenCalledWith('error', expect.any(Function));
  });

  it('getPool returns the connected pool', async () => {
    const { service, pool } = await bootService();
    expect(service.getPool()).toBe(pool);
  });

  it('onModuleDestroy closes the pool', async () => {
    const { service, pool } = await bootService();
    await service.onModuleDestroy();
    expect(pool.close).toHaveBeenCalledTimes(1);
  });

  it('onModuleDestroy is idempotent — second call does not re-close', async () => {
    const { service, pool } = await bootService();
    await service.onModuleDestroy();
    await service.onModuleDestroy();
    expect(pool.close).toHaveBeenCalledTimes(1);
  });

  it('getPool after onModuleDestroy throws', async () => {
    const { service } = await bootService();
    await service.onModuleDestroy();
    expect(() => service.getPool()).toThrow(/not initialized/);
  });
});
```

- [ ] **Step 2: Run the tests**

Run:
```bash
npx jest test/mssql.service.spec.ts
```

Expected: 6 tests pass.

- [ ] **Step 3: Commit**

```bash
git add test/mssql.service.spec.ts
git commit -m "test: cover MssqlService lifecycle (init/destroy/getPool)"
```

---

### Task 12: Test `execSP` input/output parameter handling

**Files:**
- Modify: `test/mssql.service.spec.ts`

- [ ] **Step 1: Append a new `describe` block for input/output**

Add at the bottom of `test/mssql.service.spec.ts`:

```ts
import * as mssql from 'mssql';

describe('MssqlService — execSP input/output parameters', () => {
  it('calls request.execute with the SP name', async () => {
    const { service, request } = await bootService();
    await service.execSP('dbo.sp_Test');
    expect(request.execute).toHaveBeenCalledWith('dbo.sp_Test');
  });

  it('input with type uses 3-arg signature', async () => {
    const { service, request } = await bootService();
    await service.execSP('dbo.sp_Test', [
      { name: 'id', type: mssql.Int, value: 42 },
    ]);
    expect(request.input).toHaveBeenCalledWith('id', mssql.Int, 42);
  });

  it('input without type uses 2-arg signature', async () => {
    const { service, request } = await bootService();
    await service.execSP('dbo.sp_Test', [{ name: 'name', value: 'alice' }]);
    expect(request.input).toHaveBeenCalledWith('name', 'alice');
  });

  it('output with value uses 3-arg signature', async () => {
    const { service, request } = await bootService();
    await service.execSP(
      'dbo.sp_Test',
      undefined,
      [{ name: 'out1', type: mssql.Int, value: 99 }],
    );
    expect(request.output).toHaveBeenCalledWith('out1', mssql.Int, 99);
  });

  it('output without value uses 2-arg signature', async () => {
    const { service, request } = await bootService();
    await service.execSP(
      'dbo.sp_Test',
      undefined,
      [{ name: 'out1', type: mssql.Int }],
    );
    expect(request.output).toHaveBeenCalledWith('out1', mssql.Int);
  });

  it('returns the result from request.execute', async () => {
    const { service, request } = await bootService();
    const expected = { recordsets: [[{ ok: 1 }]], recordset: [{ ok: 1 }], output: {}, rowsAffected: [1], returnValue: 0 };
    (request.execute as jest.Mock).mockResolvedValueOnce(expected);
    const result = await service.execSP('dbo.sp_Test');
    expect(result).toEqual(expected);
  });

  it('propagates errors thrown by request.execute', async () => {
    const { service, request } = await bootService();
    (request.execute as jest.Mock).mockRejectedValueOnce(new Error('SQL boom'));
    await expect(service.execSP('dbo.sp_Test')).rejects.toThrow('SQL boom');
  });
});
```

- [ ] **Step 2: Run the new tests**

Run:
```bash
npx jest test/mssql.service.spec.ts
```

Expected: 7 new tests pass (13 total in the file).

- [ ] **Step 3: Commit**

```bash
git add test/mssql.service.spec.ts
git commit -m "test: cover execSP input/output param handling and result propagation"
```

---

## Phase 6: TDD new logging behavior with `traceId` + `contextProvider`

### Task 13: Add `contextProvider` field to `MssqlConfig`

**Files:**
- Modify: `src/mssql/mssql.interface.ts`

- [ ] **Step 1: Extend `MssqlConfig` interface**

Open `src/mssql/mssql.interface.ts`. Find the `MssqlConfig` interface (after `OnMssqlPoolInit` removal):

```ts
export interface MssqlConfig extends config {
    debug?: boolean
}
```

Change to:

```ts
export interface MssqlConfig extends config {
    debug?: boolean;
    /**
     * Optional callback returning extra fields to merge into every log payload
     * (start/info/done/error) of `execSP`. Useful for attaching `traceId`,
     * `requestId`, `userId`, etc. — typically from AsyncLocalStorage.
     *
     * If the callback throws, the error is logged with phase `context_error`
     * and execSP continues with only the auto-generated `traceId`.
     */
    contextProvider?: () => Record<string, unknown>;
}
```

- [ ] **Step 2: Verify build**

Run:
```bash
npm run build
```

Expected: success.

- [ ] **Step 3: Commit**

```bash
git add src/mssql/mssql.interface.ts
git commit -m "feat: add optional contextProvider to MssqlConfig"
```

---

### Task 14: TDD — auto `traceId` baseline in start log

**Files:**
- Modify: `test/mssql.service.spec.ts`
- Modify: `src/mssql/mssql.service.ts`

- [ ] **Step 1: Write the failing tests**

Append to `test/mssql.service.spec.ts`:

```ts
const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const captureLog = (spy: jest.SpyInstance, predicate: (payload: any) => boolean): any => {
  const call = spy.mock.calls.find(([raw]) => {
    try { return predicate(JSON.parse(String(raw))); } catch { return false; }
  });
  if (!call) throw new Error(`No log entry matched predicate. Calls: ${JSON.stringify(spy.mock.calls)}`);
  return JSON.parse(String(call[0]));
};

describe('MssqlService — auto traceId in logs', () => {
  let debugSpy: jest.SpyInstance;

  beforeEach(() => {
    debugSpy = jest.spyOn(require('@nestjs/common').Logger.prototype, 'debug').mockImplementation();
  });
  afterEach(() => debugSpy.mockRestore());

  it('start log contains a UUID v4 traceId when no contextProvider configured', async () => {
    const { service } = await bootService({ debug: true });
    await service.execSP('dbo.sp_Test');
    const startLog = captureLog(debugSpy, p => p.phase === 'start');
    expect(startLog.traceId).toMatch(UUID_V4_REGEX);
    expect(startLog.sp).toBe('dbo.sp_Test');
  });

  it('different execSP calls get different traceIds', async () => {
    const { service } = await bootService({ debug: true });
    await service.execSP('dbo.sp_A');
    await service.execSP('dbo.sp_B');
    const startA = captureLog(debugSpy, p => p.phase === 'start' && p.sp === 'dbo.sp_A');
    const startB = captureLog(debugSpy, p => p.phase === 'start' && p.sp === 'dbo.sp_B');
    expect(startA.traceId).not.toBe(startB.traceId);
  });
});
```

- [ ] **Step 2: Run — expect failure**

Run:
```bash
npx jest test/mssql.service.spec.ts -t "auto traceId"
```

Expected: tests **fail** — current log format is `' execSP: DTO: ' + JSON.stringify(...)` (not pure JSON, no traceId).

- [ ] **Step 3: Rewrite `execSP` with new logging skeleton**

Open `src/mssql/mssql.service.ts`. Replace the **entire** `execSP` method (currently lines 46-81) with:

```ts
async execSP<T = any>(
    spName: string,
    inputs?: MssqlRequestInput[],
    outputs?: MssqlRequestOutput[],
): Promise<IProcedureResult<T>> {
    const debug = !!this.options.debug;
    const ctx = this.resolveContext();

    if (debug) {
        this.logger.debug(JSON.stringify({ ...ctx, sp: spName, phase: 'start', inputs, outputs }));
    }

    if (!this.pool) {
        throw new Error('MssqlService: pool not initialized. Call this after onModuleInit completes.');
    }
    const request = new sql.Request(this.pool);
    if (debug) {
        request.on('info', info => {
            this.logger.debug(JSON.stringify({ ...this.resolveContext(), sp: spName, phase: 'info', info }));
        });
    }

    if (inputs && inputs.length > 0) {
        inputs.forEach(input => {
            if (input.type) {
                request.input(input.name, input.type, input.value);
            } else {
                request.input(input.name, input.value);
            }
        });
    }

    if (outputs && outputs.length > 0) {
        outputs.forEach(output => {
            if (output.value) {
                request.output(output.name, output.type, output.value);
            } else {
                request.output(output.name, output.type);
            }
        });
    }

    const startedAt = Date.now();
    try {
        const result = await request.execute<T>(spName);
        if (debug) {
            this.logger.debug(JSON.stringify({
                ...ctx,
                sp: spName,
                phase: 'done',
                durationMs: Date.now() - startedAt,
                rowsAffected: result.rowsAffected,
                returnValue: result.returnValue,
                recordsetCount: result.recordsets?.length ?? 0,
            }));
        }
        return result;
    } catch (err) {
        this.logger.error(JSON.stringify({
            ...ctx,
            sp: spName,
            phase: 'error',
            durationMs: Date.now() - startedAt,
            error: err instanceof Error ? err.message : String(err),
        }));
        throw err;
    }
}
```

- [ ] **Step 4: Add `resolveContext` private method and `randomUUID` import**

At the top of `src/mssql/mssql.service.ts`, after the `import sql = require('mssql');` line add:

```ts
import { randomUUID } from 'node:crypto';
```

Then inside the `MssqlService` class, just before `execSP`, add:

```ts
private resolveContext(): Record<string, unknown> {
    const base: Record<string, unknown> = { traceId: randomUUID() };
    if (!this.options.contextProvider) return base;
    try {
        const provided = this.options.contextProvider() ?? {};
        return { ...base, ...provided };
    } catch (err) {
        this.logger.error(JSON.stringify({
            ...base,
            phase: 'context_error',
            error: err instanceof Error ? err.message : String(err),
        }));
        return base;
    }
}
```

- [ ] **Step 5: Run — expect pass**

Run:
```bash
npx jest test/mssql.service.spec.ts -t "auto traceId"
```

Expected: 2 tests pass.

- [ ] **Step 6: Run full spec — earlier execSP param tests should still pass**

Run:
```bash
npx jest test/mssql.service.spec.ts
```

Expected: all tests pass.

- [ ] **Step 7: Commit**

```bash
git add src/mssql/mssql.service.ts test/mssql.service.spec.ts
git commit -m "feat: add JSON-structured logging with auto traceId UUID per execSP"
```

---

### Task 15: TDD — same `traceId` across start / done of one call

**Files:**
- Modify: `test/mssql.service.spec.ts`

- [ ] **Step 1: Write the failing tests**

Append to `test/mssql.service.spec.ts`:

```ts
describe('MssqlService — traceId snapshot per execSP', () => {
  let debugSpy: jest.SpyInstance;
  beforeEach(() => { debugSpy = jest.spyOn(require('@nestjs/common').Logger.prototype, 'debug').mockImplementation(); });
  afterEach(() => debugSpy.mockRestore());

  it('start and done logs of the same execSP share the same traceId', async () => {
    const { service } = await bootService({ debug: true });
    await service.execSP('dbo.sp_X');
    const start = captureLog(debugSpy, p => p.phase === 'start' && p.sp === 'dbo.sp_X');
    const done = captureLog(debugSpy, p => p.phase === 'done' && p.sp === 'dbo.sp_X');
    expect(start.traceId).toBe(done.traceId);
  });

  it('done log includes durationMs and summary metrics, never raw recordsets', async () => {
    const { service, request } = await bootService({ debug: true });
    (request.execute as jest.Mock).mockResolvedValueOnce({
      recordsets: [[{ a: 1 }, { a: 2 }]],
      recordset: [{ a: 1 }, { a: 2 }],
      output: {},
      rowsAffected: [2],
      returnValue: 7,
    });
    await service.execSP('dbo.sp_X');
    const done = captureLog(debugSpy, p => p.phase === 'done');
    expect(typeof done.durationMs).toBe('number');
    expect(done.rowsAffected).toEqual([2]);
    expect(done.returnValue).toBe(7);
    expect(done.recordsetCount).toBe(1);
    expect(done.recordsets).toBeUndefined();
    expect(done.recordset).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run — expect pass (implementation already covers this)**

Run:
```bash
npx jest test/mssql.service.spec.ts -t "traceId snapshot"
```

Expected: 2 tests pass — because Task 14 snapshotted `ctx` at the start of `execSP` and the done log uses summary fields only.

If they **fail**, the implementation has a bug — fix `execSP` to (a) compute `ctx` once and reuse, and (b) only include summary fields in done log.

- [ ] **Step 3: Commit**

```bash
git add test/mssql.service.spec.ts
git commit -m "test: assert traceId snapshot semantics and done-log summary-only payload"
```

---

### Task 16: TDD — `contextProvider` merge + override behavior

**Files:**
- Modify: `test/mssql.service.spec.ts`

- [ ] **Step 1: Write the failing tests**

Append to `test/mssql.service.spec.ts`:

```ts
describe('MssqlService — contextProvider integration', () => {
  let debugSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
  beforeEach(() => {
    debugSpy = jest.spyOn(require('@nestjs/common').Logger.prototype, 'debug').mockImplementation();
    errorSpy = jest.spyOn(require('@nestjs/common').Logger.prototype, 'error').mockImplementation();
  });
  afterEach(() => { debugSpy.mockRestore(); errorSpy.mockRestore(); });

  it('provider returning {} → log keeps auto traceId', async () => {
    const { service } = await bootService({ debug: true, contextProvider: () => ({}) });
    await service.execSP('dbo.sp_X');
    const start = captureLog(debugSpy, p => p.phase === 'start');
    expect(start.traceId).toMatch(UUID_V4_REGEX);
  });

  it('provider returning extra fields → log has auto traceId + extras', async () => {
    const { service } = await bootService({ debug: true, contextProvider: () => ({ userId: 'u-9', tenantId: 't-1' }) });
    await service.execSP('dbo.sp_X');
    const start = captureLog(debugSpy, p => p.phase === 'start');
    expect(start.traceId).toMatch(UUID_V4_REGEX);
    expect(start.userId).toBe('u-9');
    expect(start.tenantId).toBe('t-1');
  });

  it('provider returning custom traceId → overrides auto-generated UUID', async () => {
    const { service } = await bootService({ debug: true, contextProvider: () => ({ traceId: 'custom-abc-123' }) });
    await service.execSP('dbo.sp_X');
    const start = captureLog(debugSpy, p => p.phase === 'start');
    expect(start.traceId).toBe('custom-abc-123');
    expect(start.traceId).not.toMatch(UUID_V4_REGEX);
  });

  it('provider trying to spoof phase/sp → library wins', async () => {
    const { service } = await bootService({
      debug: true,
      contextProvider: () => ({ sp: 'spoofed', phase: 'spoofed' }),
    });
    await service.execSP('dbo.sp_real');
    const start = captureLog(debugSpy, p => p.phase === 'start');
    expect(start.sp).toBe('dbo.sp_real');
    expect(start.phase).toBe('start');
  });

  it('provider invoked exactly once per execSP', async () => {
    const provider = jest.fn(() => ({ userId: 'u' }));
    const { service } = await bootService({ debug: true, contextProvider: provider });
    await service.execSP('dbo.sp_X');
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it('provider throwing → execSP still resolves and logs context_error', async () => {
    const { service } = await bootService({
      debug: true,
      contextProvider: () => { throw new Error('ALS gone'); },
    });
    await expect(service.execSP('dbo.sp_X')).resolves.toBeDefined();

    const ctxErr = errorSpy.mock.calls
      .map(c => JSON.parse(String(c[0])))
      .find(p => p.phase === 'context_error');
    expect(ctxErr).toBeDefined();
    expect(ctxErr.error).toMatch(/ALS gone/);
    expect(ctxErr.traceId).toMatch(UUID_V4_REGEX);

    // Subsequent start log uses baseline traceId
    const start = captureLog(debugSpy, p => p.phase === 'start');
    expect(start.traceId).toMatch(UUID_V4_REGEX);
  });
});
```

- [ ] **Step 2: Run — most should pass, one or two may fail**

Run:
```bash
npx jest test/mssql.service.spec.ts -t "contextProvider integration"
```

Expected: tests pass if the `resolveContext` from Task 14 was implemented correctly with `{ ...base, ...provided }` ordering. Library override of `sp`/`phase` works because the log payload spreads `...ctx` first then sets `sp` and `phase` after.

If any test fails: re-check `resolveContext` and log payload spread order in `execSP`.

- [ ] **Step 3: Commit**

```bash
git add test/mssql.service.spec.ts
git commit -m "test: cover contextProvider merge/override/throw fallback behavior"
```

---

### Task 17: TDD — error path & info event logging

**Files:**
- Modify: `test/mssql.service.spec.ts`

- [ ] **Step 1: Write the tests**

Append to `test/mssql.service.spec.ts`:

```ts
import { emitMockEvent } from './helpers/mock-mssql';

describe('MssqlService — error and info event logging', () => {
  let debugSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
  beforeEach(() => {
    debugSpy = jest.spyOn(require('@nestjs/common').Logger.prototype, 'debug').mockImplementation();
    errorSpy = jest.spyOn(require('@nestjs/common').Logger.prototype, 'error').mockImplementation();
  });
  afterEach(() => { debugSpy.mockRestore(); errorSpy.mockRestore(); });

  it('execSP error logs phase=error with duration and traceId (re-throws)', async () => {
    const { service, request } = await bootService({ debug: true });
    (request.execute as jest.Mock).mockRejectedValueOnce(new Error('connection lost'));
    await expect(service.execSP('dbo.sp_X')).rejects.toThrow('connection lost');

    const errLog = errorSpy.mock.calls.map(c => JSON.parse(String(c[0]))).find(p => p.phase === 'error');
    expect(errLog).toBeDefined();
    expect(errLog.sp).toBe('dbo.sp_X');
    expect(errLog.error).toMatch(/connection lost/);
    expect(typeof errLog.durationMs).toBe('number');
    expect(errLog.traceId).toMatch(UUID_V4_REGEX);
  });

  it('error log fires even when debug=false', async () => {
    const { service, request } = await bootService({ debug: false });
    (request.execute as jest.Mock).mockRejectedValueOnce(new Error('boom'));
    await expect(service.execSP('dbo.sp_X')).rejects.toThrow();

    const errLog = errorSpy.mock.calls.map(c => JSON.parse(String(c[0]))).find(p => p.phase === 'error');
    expect(errLog).toBeDefined();
    expect(debugSpy).not.toHaveBeenCalled();
  });

  it('debug=true subscribes to request info event and logs phase=info on emit', async () => {
    const { service, request } = await bootService({ debug: true });
    await service.execSP('dbo.sp_X');
    expect(request.on).toHaveBeenCalledWith('info', expect.any(Function));
    emitMockEvent(request, 'info', { message: 'PRINT: hello' });
    const infoLog = debugSpy.mock.calls.map(c => JSON.parse(String(c[0]))).find(p => p.phase === 'info');
    expect(infoLog).toBeDefined();
    expect(infoLog.info).toEqual({ message: 'PRINT: hello' });
    expect(infoLog.traceId).toMatch(UUID_V4_REGEX);
  });

  it('debug=false does NOT subscribe to info event', async () => {
    const { service, request } = await bootService({ debug: false });
    await service.execSP('dbo.sp_X');
    const infoSubscription = (request.on as jest.Mock).mock.calls.find(([evt]) => evt === 'info');
    expect(infoSubscription).toBeUndefined();
  });

  it('debug=false suppresses start and done logs', async () => {
    const { service } = await bootService({ debug: false });
    await service.execSP('dbo.sp_X');
    expect(debugSpy).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run — expect pass**

Run:
```bash
npx jest test/mssql.service.spec.ts -t "error and info event logging"
```

Expected: 5 tests pass.

- [ ] **Step 3: Commit**

```bash
git add test/mssql.service.spec.ts
git commit -m "test: cover error log, info event subscription, and debug gating"
```

---

## Phase 7: Coverage, docs, version, ship

### Task 18: Verify coverage ≥80%

**Files:** (none modified — verification only)

- [ ] **Step 1: Run coverage**

Run:
```bash
npm run test:cov
```

Expected: all tests pass, coverage table shows `branches/functions/lines/statements ≥ 80%` for `src/mssql/*.ts`.

- [ ] **Step 2: If under threshold — add missing tests**

If coverage falls below 80%, identify uncovered lines in the report (`coverage/lcov-report/index.html` opens in a browser). Add tests for those branches. Common gaps:

- `MssqlOptionFactory` `useExisting` not exercised → see Task 10
- `getPool()` throw branch when pool null → see Task 11 "getPool after onModuleDestroy"
- `contextProvider` ?? `{}` short-circuit → exercise by returning `undefined` from provider

Add tests + run again until threshold met.

- [ ] **Step 3: Commit (if any new tests added)**

```bash
git add test/
git commit -m "test: fill coverage gaps to meet 80% threshold"
```

---

### Task 19: Update `README.md`

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Replace `README.md` content**

Replace the entire `README.md` with:

````markdown
# @strongnguyen/nestjs-mssql

A thin NestJS DynamicModule wrapper around the [`mssql`](https://www.npmjs.com/package/mssql) driver — exposes a connection pool and a `execSP` helper for stored procedures, with optional JSON-structured logging.

> **2.0.0 is a breaking release.** See [MIGRATION.md](MIGRATION.md) for upgrade instructions from 1.x. Users who cannot migrate yet should pin `~1.1.0`.

## Requirements

- Node.js **≥ 22**
- `@nestjs/common` **^11**
- `mssql` **^11**
- `reflect-metadata` **^0.2**

## Installation

```bash
npm install @strongnguyen/nestjs-mssql mssql reflect-metadata
npm install -D @types/mssql
```

## Usage

### Synchronous registration

```ts
import { MssqlModule } from '@strongnguyen/nestjs-mssql';

@Module({
  imports: [
    MssqlModule.register({
      server: '10.0.0.1',
      port: 1433,
      user: 'sa',
      password: 'pass',
      database: 'AppDb',
      options: {
        encrypt: false,                // mssql 11 defaults to true — explicitly disable for local SQL Server without TLS cert
        trustServerCertificate: true,  // dev only
      },
    }),
  ],
  providers: [MyService],
})
export class AppModule {}
```

### Async registration

```ts
import { ConfigService } from '@nestjs/config';

MssqlModule.registerAsync({
  imports: [ConfigModule],
  useFactory: (cfg: ConfigService) => ({
    server: cfg.get('DB_HOST'),
    port: +cfg.get('DB_PORT'),
    user: cfg.get('DB_USER'),
    password: cfg.get('DB_PASS'),
    database: cfg.get('DB_NAME'),
    options: { encrypt: false, trustServerCertificate: true },
  }),
  inject: [ConfigService],
});
```

### Calling stored procedures

```ts
import { Injectable } from '@nestjs/common';
import { MssqlService } from '@strongnguyen/nestjs-mssql';
import * as sql from 'mssql';

@Injectable()
export class UserService {
  constructor(private readonly mssql: MssqlService) {}

  async getUser(id: number) {
    const { recordset } = await this.mssql.getPool()
      .request()
      .input('id', sql.Int, id)
      .query('SELECT TOP 1 * FROM dbo.User WHERE Id = @id');
    return recordset[0];
  }

  async createUser(name: string) {
    const result = await this.mssql.execSP(
      'dbo.sp_CreateUser',
      [{ name: 'name', type: sql.NVarChar, value: name }],
      [{ name: 'newId', type: sql.Int }],
    );
    return result.output.newId;
  }
}
```

### JSON-structured logging with `traceId`

Set `debug: true` and every `execSP` call emits 4-phase JSON logs (`start` / `info` / `done` / `error`). Each call has a fresh auto-generated `traceId` (UUID v4) for correlation:

```json
{"traceId":"7f3a...","sp":"dbo.sp_CreateUser","phase":"start","inputs":[...],"outputs":[...]}
{"traceId":"7f3a...","sp":"dbo.sp_CreateUser","phase":"done","durationMs":42,"rowsAffected":[1],"returnValue":0,"recordsetCount":0}
```

Error logs fire **regardless of `debug`** so failures are never silenced.

### Attaching outer-system context (HTTP trace, user ID, ...)

Provide a `contextProvider` to merge extra fields into every log payload. Typical pattern with `AsyncLocalStorage`:

```ts
import { AsyncLocalStorage } from 'node:async_hooks';

export const requestContext = new AsyncLocalStorage<{ traceId?: string; userId?: string }>();

MssqlModule.register({
  // ...connection options...
  debug: true,
  contextProvider: () => requestContext.getStore() ?? {},
});

// In a NestJS middleware/interceptor
@Injectable()
export class TraceMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction) {
    requestContext.run(
      { traceId: req.headers['x-trace-id'] as string, userId: (req as any).user?.id },
      () => next(),
    );
  }
}
```

If `contextProvider` returns `{ traceId }`, it overrides the auto-generated UUID. If it throws, the library logs `phase: 'context_error'` and continues with the baseline UUID.

## License

MIT
````

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: rewrite README for v2.0 — drop @MssqlPool, add contextProvider example"
```

---

### Task 20: Create `MIGRATION.md`

**Files:**
- Create: `MIGRATION.md`

- [ ] **Step 1: Write `MIGRATION.md` at repo root**

````markdown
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
````

- [ ] **Step 2: Commit**

```bash
git add MIGRATION.md
git commit -m "docs: add 1.x to 2.0 migration guide"
```

---

### Task 21: Create `CHANGELOG.md`

**Files:**
- Create: `CHANGELOG.md`

- [ ] **Step 1: Write `CHANGELOG.md` at repo root**

```markdown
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
```

- [ ] **Step 2: Commit**

```bash
git add CHANGELOG.md
git commit -m "docs: add 2.0.0 changelog"
```

---

### Task 22: Final verification & publish-ready state

**Files:** (none modified — verification only)

- [ ] **Step 1: Clean install from lockfile**

Run:
```bash
rm -rf node_modules dist coverage
npm install
```

(PowerShell: `Remove-Item -Recurse -Force node_modules, dist, coverage; npm install`)

Expected: clean install, no scanner package pulled.

- [ ] **Step 2: Full build**

Run:
```bash
npm run build
```

Expected: success. `dist/` contains:
- `index.js`, `index.d.ts`
- `mssql/mssql.module.js`, `mssql.module.d.ts`
- `mssql/mssql.service.js`, `mssql.service.d.ts`
- `mssql/mssql.interface.js`, `mssql.interface.d.ts`
- `mssql/mssql.constants.js`, `mssql.constants.d.ts`
- `mssql/mssql.provider.js`, `mssql.provider.d.ts`
- **No** `mssql/mssql.decorators.*`

- [ ] **Step 3: Full test + coverage**

Run:
```bash
npm run test:cov
```

Expected: all tests pass; coverage ≥80% globally.

- [ ] **Step 4: Verify no scanner residue**

Run:
```bash
grep -r "nestjs-scanner\|MssqlPool\|OnMssqlPoolInit\|MSSQL_POOL_METADATA" src/ dist/ test/
```

Expected: no matches.

- [ ] **Step 5: Verify peer deps in published shape**

Run:
```bash
npm pack --dry-run
```

Expected output includes `dist/`, `README.md`, `MIGRATION.md`, `CHANGELOG.md`, `LICENSE`, `package.json`. Should **not** include `src/`, `test/`, `node_modules/`.

- [ ] **Step 6: Tag and commit version note**

The version was already bumped in Task 1. Verify:

```bash
node -e "console.log(require('./package.json').version)"
```

Expected: `2.0.0`.

Create an annotated git tag:

```bash
git tag -a v2.0.0 -m "Release 2.0.0 — NestJS 11 upgrade & scanner removal"
```

- [ ] **Step 7: Print final status for human reviewer**

Run:
```bash
git log --oneline master ^origin/master
git status
```

Expected: clean working tree; series of commits from Task 1 to Task 22 ready to push.

**Do NOT push to remote or `npm publish` in this plan** — those are human-driven actions requiring explicit user approval.

---

## Self-review checklist (run BEFORE handing off to executor)

Skim the spec and verify each requirement maps to at least one task:

- [x] Remove `@MssqlPool()` decorator → Task 7
- [x] Remove `OnMssqlPoolInit` interface → Task 7
- [x] Remove `MSSQL_POOL_METADATA` constant → Task 7
- [x] Remove `@quickts/nestjs-scanner` dependency → Task 1 (package.json), Tasks 5–6 (code)
- [x] NestJS upgrade ^8 → ^11 → Task 1
- [x] Node.js ≥22 → Task 1 (`engines.node`)
- [x] mssql ^8 → ^11 → Task 1, Task 4 (`Promise` import fix)
- [x] TypeScript ^5.4 → Task 1, Task 2 (tsconfig strict)
- [x] `peerDependencies` restructure → Task 1
- [x] `@nestjs/common`, `mssql`, `reflect-metadata` as peer → Task 1
- [x] Jest + `@nestjs/testing` → Tasks 1, 3, 9–17
- [x] 80% coverage threshold → Task 3 (config), Task 18 (verify)
- [x] JSON structured 4-phase logging → Task 14 (impl), Tasks 14–17 (tests)
- [x] Auto `traceId` UUID per execSP → Task 14
- [x] Same `traceId` across phases of one call → Task 15
- [x] Optional `contextProvider` hook → Tasks 13 (type), 14 (impl), 16 (tests)
- [x] `contextProvider` override traceId → Task 16
- [x] `contextProvider` throw fallback → Task 16
- [x] Error log fires regardless of `debug` → Task 17
- [x] Done log excludes raw recordsets → Task 15
- [x] `getPool()` throws when pool null → Tasks 4, 11
- [x] Module test: register/registerAsync/useClass/useExisting → Tasks 9, 10
- [x] MIGRATION.md → Task 20
- [x] CHANGELOG.md → Task 21
- [x] README updated → Task 19
- [x] `jest.config.ts` → Task 3
- [x] `test/helpers/mock-mssql.ts` → Task 8
- [x] Version bump 1.1.1 → 2.0.0 → Task 1 + Task 22 (tag)

No gaps detected.

---

## Execution handoff

Plan complete and saved to `docs/superpowers/plans/2026-05-28-nestjs11-upgrade-and-scanner-removal.md`. Two execution options:

1. **Subagent-Driven (recommended)** — I dispatch a fresh subagent per task, review between tasks, fast iteration.

2. **Inline Execution** — Execute tasks in this session using executing-plans, batch execution with checkpoints.

**Which approach?**
