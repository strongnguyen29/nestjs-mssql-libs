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
