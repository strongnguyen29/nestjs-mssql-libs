# Design Spec: NestJS 11 Upgrade & Scanner Removal (v2.0.0)

**Date:** 2026-05-28
**Status:** Approved (pending user review)
**Target version:** `@strongnguyen/nestjs-mssql@2.0.0`
**Type:** Breaking change / major refactor

## 1. Mục tiêu

Refactor library `@strongnguyen/nestjs-mssql` để:

1. **Loại bỏ phụ thuộc `@quickts/nestjs-scanner`** — package nội bộ ít maintain, chỉ phục vụ 2 tính năng phụ.
2. **Loại bỏ API decorator `@MssqlPool()` và interface `OnMssqlPoolInit`** — pattern này không phải API chính (README luôn dùng constructor injection), gây phức tạp lifecycle (field `null` trong constructor) và là lý do duy nhất cần scanner.
3. **Nâng cấp toolchain**: NestJS `^8` → `^11`, Node.js → `>=22`, mssql `^8` → `^11`, TypeScript `^4.6` → `^5.4`.
4. **Sửa cấu trúc `package.json`**: chuyển `@nestjs/common` và `mssql` từ `devDependencies` sang `peerDependencies` đúng chuẩn library.
5. **Bổ sung test infrastructure**: thay mocha bằng Jest + `@nestjs/testing`, viết unit tests với mock cho `ConnectionPool`/`Request`, coverage tối thiểu 80%.
6. **Cải tiến logging trong `execSP`**: chuyển sang JSON structured log, gate nhất quán theo `debug` flag, log 2 thời điểm (start / done) + log error luôn-luôn.
7. **Thêm trace context hook + auto `traceId`**: library luôn sinh `traceId` (UUID v4) mỗi `execSP` call để log luôn có ID correlate; optional `contextProvider` trong `MssqlConfig` cho phép consumer override hoặc bổ sung field khác.

Library vẫn giữ tinh thần "thin wrapper" quanh driver `mssql` — không thêm API mới (query helper, transaction helper, multi-pool, v.v.).

## 2. Public API sau refactor

### Bị xóa hoàn toàn

- `@MssqlPool()` decorator → file `src/mssql/mssql.decorators.ts`
- `OnMssqlPoolInit` interface → khỏi `src/mssql/mssql.interface.ts`
- `MSSQL_POOL_METADATA` constant → khỏi `src/mssql/mssql.constants.ts`
- Các export tương ứng trong `src/index.ts`

### Giữ nguyên signature

```ts
// Module
MssqlModule.register(options: MssqlConfig): DynamicModule
MssqlModule.registerAsync(options: MssqlModuleAsyncOptions): DynamicModule

// Service
class MssqlService {
  getPool(): ConnectionPool
  execSP<T = any>(spName: string, inputs?: MssqlRequestInput[], outputs?: MssqlRequestOutput[]): Promise<IProcedureResult<T>>
}

// Types — có 1 thay đổi (contextProvider mới)
interface MssqlConfig extends config {
  debug?: boolean
  contextProvider?: () => Record<string, unknown>   // ← thêm mới (optional)
}
interface MssqlOptionFactory { createMssqlConnectOptions(): Promise<MssqlConfig> | MssqlConfig }
interface MssqlModuleAsyncOptions { useExisting?, useClass?, useFactory?, inject?, imports? }
type MssqlRequestInput = { name, type?, value }
type MssqlRequestOutput = { name, type, value? }
```

### Trace context: auto `traceId` + optional `contextProvider`

**Default behavior (không cần config gì):** Mỗi `execSP` call library tự sinh một `traceId` (UUID v4 qua `crypto.randomUUID()`) và include vào mọi log payload (start/info/done/error) của call đó. Đảm bảo log luôn có ít nhất 1 ID để correlate, kể cả khi consumer chưa setup gì.

**Optional `contextProvider`:** Nếu khai báo, library gọi `contextProvider()` và merge kết quả **đè lên** auto-generated context. Cho phép consumer:
- Override `traceId` bằng ID từ HTTP request hoặc OTel trace
- Bổ sung field khác như `requestId`, `userId`, `tenantId`, v.v.

Consumer setup pattern điển hình với `AsyncLocalStorage`:

```ts
// app.module.ts — setup ALS một lần
import { AsyncLocalStorage } from 'node:async_hooks';
export const requestContext = new AsyncLocalStorage<{ traceId?: string; userId?: string }>();

MssqlModule.register({
  server: '...',
  database: '...',
  debug: true,
  contextProvider: () => requestContext.getStore() ?? {},
});

// middleware — chạy 1 lần đầu request
@Injectable()
export class TraceMiddleware implements NestMiddleware {
  use(req, res, next) {
    requestContext.run(
      { traceId: req.headers['x-trace-id'], userId: req.user?.id },
      () => next(),
    );
  }
}
```

Library hoàn toàn không phụ thuộc `AsyncLocalStorage` — `contextProvider` chỉ là pure function consumer tự viết. Có thể nguồn từ ALS, Nest `REQUEST` scope, fastify request context, hay bất kỳ cơ chế nào.

**Behavior matrix:**

| Tình huống | Log payload có gì |
|------------|-------------------|
| Không khai báo `contextProvider` | `{ traceId: <auto-uuid> }` |
| `contextProvider` trả `{}` | `{ traceId: <auto-uuid> }` |
| `contextProvider` trả `{ userId: 'u1' }` | `{ traceId: <auto-uuid>, userId: 'u1' }` |
| `contextProvider` trả `{ traceId: 'abc' }` | `{ traceId: 'abc' }` (override) |
| `contextProvider` trả `{ traceId: 'abc', userId: 'u1' }` | `{ traceId: 'abc', userId: 'u1' }` |
| `contextProvider` throw | `{ traceId: <auto-uuid> }` + log `context_error` |

### Thay đổi internal

`MssqlService.onModuleInit()` đơn giản hóa từ 3 việc → 1 việc:

```ts
async onModuleInit() {
  this.pool = new ConnectionPool(this.options);
  await this.pool.connect();
  this.pool.on('error', err => this.logger.error(err));
}
```

`MssqlService` constructor bỏ `ScannerService`:

```ts
constructor(@Inject(MSSQL_POOL_OPTIONS) private readonly options: MssqlConfig) {}
```

`MssqlModule.register / registerAsync` bỏ `ScannerModule.forRoot(false)` khỏi `imports`.

### Logging mới trong `execSP`

JSON structured, gate nhất quán theo `debug` flag, lỗi luôn log:

| Thời điểm | Level | Gate `debug` | Payload |
|-----------|-------|--------------|---------|
| Trước khi gọi SP | `debug` | Có | `{ sp, phase: 'start', inputs, outputs }` |
| Driver `info` event | `debug` | Có | `{ sp, phase: 'info', info }` |
| Sau khi SP thành công | `debug` | Có | `{ sp, phase: 'done', durationMs, rowsAffected, returnValue, recordsetCount }` |
| Khi SP throw | `error` | **Không** | `{ sp, phase: 'error', durationMs, error }` |

**Quy tắc:** Không bao giờ dump toàn bộ `result.recordsets` (có thể chứa hàng nghìn record + PII). Chỉ log metric tóm tắt.

Skeleton:

```ts
import { randomUUID } from 'node:crypto';

private resolveContext(): Record<string, unknown> {
  // Luôn có traceId UUID làm baseline
  const base: Record<string, unknown> = { traceId: randomUUID() };

  if (!this.options.contextProvider) return base;

  try {
    const provided = this.options.contextProvider() ?? {};
    // Provider override baseline — nếu có traceId riêng thì dùng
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

async execSP<T = any>(spName, inputs?, outputs?): Promise<IProcedureResult<T>> {
  const debug = !!this.options.debug;
  const ctx = this.resolveContext();

  if (debug) this.logger.debug(JSON.stringify({ ...ctx, sp: spName, phase: 'start', inputs, outputs }));

  const request = new sql.Request(this.pool);
  if (debug) request.on('info', info =>
    this.logger.debug(JSON.stringify({ ...this.resolveContext(), sp: spName, phase: 'info', info })));

  // input/output setup (không đổi)

  const startedAt = Date.now();
  try {
    const result = await request.execute<T>(spName);
    if (debug) {
      this.logger.debug(JSON.stringify({
        ...ctx, sp: spName, phase: 'done',
        durationMs: Date.now() - startedAt,
        rowsAffected: result.rowsAffected,
        returnValue: result.returnValue,
        recordsetCount: result.recordsets?.length ?? 0,
      }));
    }
    return result;
  } catch (err) {
    this.logger.error(JSON.stringify({
      ...ctx, sp: spName, phase: 'error',
      durationMs: Date.now() - startedAt,
      error: err instanceof Error ? err.message : String(err),
    }));
    throw err;
  }
}
```

**Lưu ý implementation:**
- `ctx` (gồm `traceId` + provider output) được resolve **1 lần đầu** mỗi `execSP` để snapshot tại thời điểm bắt đầu — start/done/error/info của cùng 1 call có **cùng `traceId`** để correlate.
- `traceId` baseline được sinh từ `crypto.randomUUID()` (Node built-in, không cần dep ngoài; chuẩn UUID v4, 36 ký tự).
- Provider output spread **sau** baseline → có quyền override `traceId` nếu consumer muốn dùng ID từ HTTP request hoặc OTel trace.
- Trace fields spread **đầu tiên** khi log → `sp`/`phase` chính của library override nếu trùng key (safety net không cho provider giả `phase`).

## 3. Dependency & toolchain changes

### `package.json`

```json
{
  "version": "2.0.0",
  "engines": { "node": ">=22.0.0" },
  "peerDependencies": {
    "@nestjs/common": "^11.0.0",
    "mssql": "^11.0.0",
    "reflect-metadata": "^0.2.0"
  },
  "devDependencies": {
    "@nestjs/common":  "^11.0.0",
    "@nestjs/core":    "^11.0.0",
    "@nestjs/platform-express": "^11.0.0",
    "@nestjs/testing": "^11.0.0",
    "@types/jest":     "^29.x",
    "@types/mssql":    "^9.x",
    "@types/node":     "^22.x",
    "jest":            "^29.x",
    "ts-jest":         "^29.x",
    "mssql":           "^11.0.0",
    "reflect-metadata": "^0.2.0",
    "rimraf":          "^5.x",
    "rxjs":            "^7.8.x",
    "ts-node":         "^10.x",
    "tsconfig-paths":  "^4.x",
    "typescript":      "^5.4.x"
  },
  "dependencies": {},
  "scripts": {
    "build": "rimraf dist && tsc -p tsconfig.json",
    "test": "jest",
    "test:watch": "jest --watch",
    "test:cov": "jest --coverage"
  }
}
```

Bỏ: `@quickts/nestjs-scanner`, `@types/mocha`, `mocha`. `dependencies` thành rỗng → library zero-dep ngoài peer.

Xóa: scripts `start`, `start:dev`, `start:prod` (boilerplate vô nghĩa cho library).

### `tsconfig.json`

| Field | Mới | Lý do |
|-------|-----|-------|
| `target` | `es2022` | Node 22 hỗ trợ đầy đủ |
| `module` | `commonjs` | Giữ (NestJS dùng CJS) |
| `strict` | `true` | Bắt `any` ngầm và `null` |
| `strictNullChecks` | `true` | Sửa `pool: ConnectionPool = null` thành `ConnectionPool \| null` |
| `skipLibCheck` | `true` | Né type lỗi thư viện thứ ba |
| `esModuleInterop` | `true` | Cho phép `import sql from 'mssql'` |

### `jest.config.ts` (mới, root)

```ts
export default {
  preset: 'ts-jest',
  testEnvironment: 'node',
  rootDir: '.',
  testMatch: ['<rootDir>/test/**/*.spec.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/index.ts'],
  coverageThreshold: { global: { branches: 80, functions: 80, lines: 80, statements: 80 } },
};
```

### Breaking changes trong code phải sửa

1. **`src/mssql/mssql.service.ts:4`** — bỏ `Promise` khỏi `import { ... } from "mssql"` (mssql 10+ không export `Promise` nữa).
2. **`src/mssql/mssql.service.ts:11`** — đổi `private pool: ConnectionPool = null` thành `private pool: ConnectionPool | null = null` (strict null check).
3. **`src/mssql/mssql.interface.ts`** — `Promise<MssqlConfig>` ở `MssqlOptionFactory` đang dùng `Promise` global (đúng) — không sửa.

## 4. Migration impact cho consumer

### MIGRATION.md (mới, root)

Tạo file `MIGRATION.md` với 4 breaking changes, mỗi mục có code before/after để copy-paste:

#### 1. `@MssqlPool()` decorator bị xóa

**Trước (1.x):**
```ts
@Injectable()
export class MyService {
  @MssqlPool() private pool: ConnectionPool;
  async query() { return this.pool.query('SELECT 1'); }
}
```

**Sau (2.0):**
```ts
@Injectable()
export class MyService {
  constructor(private mssql: MssqlService) {}
  async query() { return this.mssql.getPool().query('SELECT 1'); }
}
```

#### 2. `OnMssqlPoolInit` interface bị xóa

**Trước (1.x):**
```ts
@Injectable()
export class MyService implements OnMssqlPoolInit {
  async onMssqlPoolInit(pool: ConnectionPool) { /* setup */ }
}
```

**Sau (2.0):** Dùng `OnModuleInit` chuẩn của NestJS:
```ts
@Injectable()
export class MyService implements OnModuleInit {
  constructor(private mssql: MssqlService) {}
  async onModuleInit() {
    const pool = this.mssql.getPool();
    /* setup */
  }
}
```

**Lưu ý timing:** NestJS gọi `onModuleInit` theo thứ tự dependency graph. `MyService` phụ thuộc `MssqlService` → Nest đảm bảo `MssqlService.onModuleInit` (đã connect pool) chạy trước → pattern này an toàn.

#### 3. Yêu cầu môi trường mới

| | 1.x | 2.0 |
|---|---|---|
| Node.js | `>=14` (de-facto) | `>=22` |
| `@nestjs/common` | `^8` | `^11` |
| `mssql` | `^8` (devDep) | `^11` (peerDep) |
| `reflect-metadata` | (không khai báo) | `^0.2.0` (peerDep) |

Consumer phải: upgrade Node 22, cài `mssql` và `reflect-metadata` ở project root (peerDep không tự kéo theo), đồng bộ `@nestjs/common` toàn dự án.

#### 4. mssql 11 mặc định `encrypt: true`

Driver bật TLS theo mặc định. SQL Server local không cài cert sẽ lỗi `self signed certificate`. Khai báo tường minh:

```ts
options: { encrypt: false, trustServerCertificate: true }  // cho dev
```

### Versioning & release

- Nhảy `1.1.1` → `2.0.0` (major bump).
- Tạo `CHANGELOG.md` mới với prefix `BREAKING:` cho từng mục.
- Tag git `v2.0.0`, publish npm với dist-tag `latest`.
- **1.x EOL**: không maintain branch song song, không patch security. README ghi note: "Người dùng chưa migrate được nên pin `~1.1.0`".

## 5. Test strategy

### Cấu trúc

```
test/
├── mssql.service.spec.ts        # Unit test cho MssqlService
├── mssql.module.spec.ts         # Unit test cho register/registerAsync
└── helpers/
    └── mock-mssql.ts            # Factory tạo mock ConnectionPool/Request
```

### Mock strategy

Mock module `mssql` ở mức cao nhất bằng `jest.mock('mssql', ...)`. Tránh dùng SQL Server thật → test chạy nhanh, không cần Docker, CI không phụ thuộc hạ tầng.

```ts
// test/helpers/mock-mssql.ts
export const createMockPool = () => ({
  connect: jest.fn().mockResolvedValue(undefined),
  close:   jest.fn().mockResolvedValue(undefined),
  on:      jest.fn(),
  query:   jest.fn(),
});

export const createMockRequest = () => ({
  input:   jest.fn().mockReturnThis(),
  output:  jest.fn().mockReturnThis(),
  on:      jest.fn().mockReturnThis(),
  execute: jest.fn().mockResolvedValue({
    recordsets: [[{ id: 1 }]],
    recordset:  [{ id: 1 }],
    output:     {},
    rowsAffected: [1],
    returnValue: 0,
  }),
});
```

### Test cases — `mssql.service.spec.ts`

| Case | Assertion |
|------|-----------|
| `onModuleInit` connect pool | `pool.connect` được gọi 1 lần |
| `onModuleInit` đăng ký error handler | `pool.on('error', fn)` được gọi |
| `onModuleDestroy` đóng pool | `pool.close` được gọi 1 lần |
| `onModuleDestroy` gọi 2 lần không lỗi | Lần 2 không throw, không gọi `pool.close` thêm (idempotent) |
| `getPool()` trả pool đã connect | Reference equal với mock pool |
| `execSP` không có input/output | `request.execute(spName)` được gọi đúng tên |
| `execSP` input có `type` | `request.input(name, type, value)` được gọi (3 args) |
| `execSP` input không `type` | `request.input(name, value)` được gọi (2 args) |
| `execSP` output có `value` | `request.output(name, type, value)` được gọi (3 args) |
| `execSP` output không `value` | `request.output(name, type)` được gọi (2 args) |
| `debug: true` — log start | `logger.debug` được gọi với JSON chứa `"phase":"start"` **trước** khi execute resolve |
| `debug: true` — log done có duration | `logger.debug` được gọi với JSON chứa `"phase":"done"` và field `durationMs` là number |
| `debug: true` — log done không chứa recordset thực | Args của log step done **không** chứa key `recordsets` (chỉ `recordsetCount`) |
| `debug: true` — driver info được log | `request.on('info', fn)` được đăng ký; trigger fn → `logger.debug` chứa `"phase":"info"` |
| `debug: false` — không log start/done/info | `logger.debug` không gọi; `request.on('info')` không đăng ký |
| SP throw — log error có duration | `logger.error` được gọi với JSON chứa `"phase":"error"` và `durationMs` |
| SP throw — log error kể cả `debug: false` | `logger.error` vẫn được gọi |
| SP throw — error vẫn re-throw | `await execSP(...)` reject với cùng error instance |
| `contextProvider` undefined — log có auto `traceId` | Log payload chứa `traceId` match regex UUID v4 |
| `contextProvider` trả `{}` — log có auto `traceId` | Log payload vẫn chứa auto-generated `traceId` |
| `contextProvider` trả `{ userId }` — log có cả auto `traceId` + userId | Log chứa cả `traceId` (UUID) và `userId` |
| `contextProvider` trả `{ traceId: 'custom-abc' }` — override | Log có `"traceId":"custom-abc"`, KHÔNG có UUID v4 |
| Cùng 1 execSP — start/done có cùng `traceId` | Extract traceId từ 2 log entries → bằng nhau |
| 2 execSP khác nhau — `traceId` khác nhau | Extract traceId từ 2 calls → khác nhau (UUID unique) |
| `contextProvider` được gọi đúng 1 lần / execSP | Provider mock invoke count === 1 sau 1 execSP thành công |
| `contextProvider` throw — không break execSP, log context_error có traceId | `execSP` vẫn trả result; `logger.error` được gọi với `"phase":"context_error"` và có `traceId`; log start/done có auto `traceId` |
| Trace key trùng `sp`/`phase` — library override | Provider trả `{ sp: 'fake', phase: 'fake' }` thì log vẫn có `"sp":"<spName thực>"` và `"phase":"start"` |

### Test cases — `mssql.module.spec.ts`

| Case | Assertion |
|------|-----------|
| `register(options)` provide `MSSQL_POOL_OPTIONS` đúng value | Dùng `Test.createTestingModule(...).compile()` rồi resolve token |
| `registerAsync({ useFactory })` resolve factory → `MSSQL_POOL_OPTIONS` | Factory được gọi với inject deps |
| `registerAsync({ useClass })` instantiate class & gọi `createMssqlConnectOptions` | Spy method được gọi 1 lần |
| `registerAsync({ useExisting })` reuse instance đã có | Không tạo instance mới |
| Module export `MssqlService` | `module.get(MssqlService)` trả instance |
| Module **không** import `ScannerModule` | Verify module metadata không chứa scanner provider |

### Coverage target

`coverageThreshold` 80% cho branches/functions/lines/statements (cấu hình trong `jest.config.ts`). Jest fail nếu dưới ngưỡng → block PR.

### Out of scope

- **GitHub Actions CI**: không bổ sung trong phạm vi v2.0.0. Có thể là việc tiếp theo trong release sau.
- **Integration test với SQL Server thật**: không bổ sung. Mock đã đủ cho coverage logic của library này.

## 6. Files affected

### Created

- `MIGRATION.md`
- `CHANGELOG.md`
- `jest.config.ts`
- `test/mssql.service.spec.ts`
- `test/mssql.module.spec.ts`
- `test/helpers/mock-mssql.ts`

### Modified

- `package.json` (deps + scripts + engines + version)
- `tsconfig.json` (strict mode + target es2022)
- `README.md` (cập nhật ví dụ — bỏ `@MssqlPool()`, thêm note `encrypt`)
- `src/index.ts` (bỏ export decorator + interface)
- `src/mssql/mssql.module.ts` (bỏ `ScannerModule.forRoot(false)`)
- `src/mssql/mssql.service.ts` (bỏ ScannerService, sửa import, logging mới, types chặt)
- `src/mssql/mssql.interface.ts` (bỏ `OnMssqlPoolInit`)
- `src/mssql/mssql.constants.ts` (bỏ `MSSQL_POOL_METADATA`)

### Deleted

- `src/mssql/mssql.decorators.ts`

## 7. Rủi ro & mitigation

| Rủi ro | Khả năng | Mitigation |
|--------|----------|------------|
| Consumer phụ thuộc `@MssqlPool()` không biết phải migrate | Trung bình | `MIGRATION.md` chi tiết, CHANGELOG ghi rõ "BREAKING" |
| mssql 11 có breaking khác chưa lường | Thấp | Đã kiểm tra: chỉ import `Promise` phải bỏ; còn lại API ổn định |
| TypeScript strict bật làm lộ nhiều type error | Trung bình | Codebase chỉ 6 file, scope kiểm soát được; fix inline khi compile |
| Test mock không phản ánh hành vi mssql thật | Thấp | Mock ở level interface, không stub deep — nếu interface đúng thì hành vi đúng |
| Jest setup mất thời gian | Thấp | Cấu hình `ts-jest` chuẩn, không có monorepo phức tạp |

## 8. Acceptance criteria

- [ ] `npm install` thành công với Node 22 + npm 10
- [ ] `npm run build` không có TypeScript error
- [ ] `npm test` pass 100% test cases liệt kê ở Section 5
- [ ] `npm run test:cov` đạt ≥80% mọi metric
- [ ] `MIGRATION.md` và `CHANGELOG.md` đầy đủ nội dung Section 4
- [ ] README cập nhật: bỏ ví dụ `@MssqlPool()`, thêm note về `encrypt`
- [ ] `package.json` có version `2.0.0`, `engines.node >=22.0.0`, `peerDependencies` đúng cấu trúc
- [ ] Không còn import `@quickts/nestjs-scanner` ở bất kỳ file nào trong `src/`
- [ ] Không còn file `src/mssql/mssql.decorators.ts`
- [ ] Không còn export `MssqlPool`, `OnMssqlPoolInit`, `MSSQL_POOL_METADATA`
- [ ] `MssqlConfig` có optional field `contextProvider?: () => Record<string, unknown>`
- [ ] Mỗi `execSP` call log payload (start/info/done/error) **luôn** có `traceId` (UUID v4 từ `crypto.randomUUID()`) — kể cả khi không khai báo `contextProvider`
- [ ] Cùng 1 `execSP` call thì start/done/error có cùng `traceId`; 2 call khác nhau thì khác
- [ ] `contextProvider` trả object có `traceId` thì override auto-generated; trả các field khác (vd `userId`) thì merge thêm
- [ ] `contextProvider` throw không break `execSP`; log `context_error` với `traceId` baseline
- [ ] README có ví dụ setup `contextProvider` với `AsyncLocalStorage` cho trace correlation từ HTTP layer

## 9. Next step

Sau khi spec này được duyệt, chuyển sang **writing-plans skill** để tạo plan triển khai chi tiết (phân chia thành các bước nhỏ, thứ tự thực thi, checkpoint review).
