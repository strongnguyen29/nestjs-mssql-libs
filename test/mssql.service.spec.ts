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

describe('MssqlService — execSP input/output parameters', () => {
  it('calls request.execute with the SP name', async () => {
    const { service, request } = await bootService();
    await service.execSP('dbo.sp_Test');
    expect(request.execute).toHaveBeenCalledWith('dbo.sp_Test');
  });

  it('input with type uses 3-arg signature', async () => {
    const { service, request } = await bootService();
    await service.execSP('dbo.sp_Test', [
      { name: 'id', type: sql.Int, value: 42 },
    ]);
    expect(request.input).toHaveBeenCalledWith('id', sql.Int, 42);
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
      [{ name: 'out1', type: sql.Int, value: 99 }],
    );
    expect(request.output).toHaveBeenCalledWith('out1', sql.Int, 99);
  });

  it('output without value uses 2-arg signature', async () => {
    const { service, request } = await bootService();
    await service.execSP(
      'dbo.sp_Test',
      undefined,
      [{ name: 'out1', type: sql.Int }],
    );
    expect(request.output).toHaveBeenCalledWith('out1', sql.Int);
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

    const start = captureLog(debugSpy, p => p.phase === 'start');
    expect(start.traceId).toMatch(UUID_V4_REGEX);
  });
});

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
