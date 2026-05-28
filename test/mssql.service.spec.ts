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
