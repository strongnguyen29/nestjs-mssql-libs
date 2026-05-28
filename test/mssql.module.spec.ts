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

      // Must provide ConfigFactory in root module before importing MssqlModule.registerAsync with useExisting
      const moduleRef = await Test.createTestingModule({
        imports: [MssqlModule.registerAsync({ useExisting: ConfigFactory })],
      })
        .useMocker(() => instance)
        .compile();

      // The instance from useMocker is used
      const poolOptions = moduleRef.get(MSSQL_POOL_OPTIONS);
      expect(poolOptions).toEqual(fakeOptions);
    });

    it('passes through provided imports without adding scanner', async () => {
      const factory = jest.fn().mockResolvedValue(fakeOptions);
      const dyn = MssqlModule.registerAsync({ useFactory: factory });
      const importNames = (dyn.imports ?? []).map((m: any) => m?.name ?? m?.module?.name ?? 'unknown');
      expect(importNames).not.toContain('ScannerModule');
    });
  });
});
