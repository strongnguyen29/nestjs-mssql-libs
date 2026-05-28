import { Injectable, Inject, Logger, OnModuleInit, OnModuleDestroy } from "@nestjs/common";
import { MSSQL_POOL_OPTIONS } from "./mssql.constants";
import { ConnectionPool, IProcedureResult } from "mssql";
import sql = require('mssql');
import { randomUUID } from 'node:crypto';
import {MssqlConfig, MssqlRequestInput, MssqlRequestOutput} from "./mssql.interface";

@Injectable()
export class MssqlService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger("MssqlService");
    private pool: ConnectionPool | null = null;
    constructor(
        @Inject(MSSQL_POOL_OPTIONS) private readonly options: MssqlConfig,
    ) {}

    async onModuleInit() {
        this.pool = new ConnectionPool(this.options);
        await this.pool.connect();
        this.pool.on('error', err => this.logger.error(err));
    }

    async onModuleDestroy() {
        if (this.pool) {
            await this.pool.close();

            this.pool = null;
        }
    }

    getPool(): ConnectionPool {
        if (!this.pool) {
            throw new Error('MssqlService: pool not initialized. Call this after onModuleInit completes.');
        }
        return this.pool;
    }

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
}
