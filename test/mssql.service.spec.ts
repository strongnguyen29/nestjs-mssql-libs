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
