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
