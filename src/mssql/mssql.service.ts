import { Injectable, Inject, Logger, OnModuleInit, OnModuleDestroy } from "@nestjs/common";
import { ScannerService } from "@quickts/nestjs-scanner";
import { MSSQL_POOL_OPTIONS, MSSQL_POOL_METADATA } from "./mssql.constants";
import { ConnectionPool, IProcedureResult } from "mssql";
import sql = require('mssql');
import {MssqlConfig, MssqlRequestInput, MssqlRequestOutput} from "./mssql.interface";

@Injectable()
export class MssqlService implements OnModuleInit, OnModuleDestroy {
    private readonly logger = new Logger("MssqlService");
    private pool: ConnectionPool | null = null;
    constructor(
        @Inject(MSSQL_POOL_OPTIONS) private readonly options: MssqlConfig, //
        private readonly scannerService: ScannerService
    ) {}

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

    async execSP(spName: string, inputs?: MssqlRequestInput[], outputs?: MssqlRequestOutput[]): Promise<IProcedureResult<any>> {
        this.logger.debug(' execSP: DTO: ' + JSON.stringify({ spName, inputs: inputs, outputs: outputs }))
        const request = new sql.Request(this.getPool());
        if (this.options.debug) {
            request.on('info', info => {
                this.logger.debug(' execSP: sql log: ' + JSON.stringify({ info: info }));
            })
        }

        if (inputs && inputs.length > 0) {
            inputs.forEach((input) => {
                if (input.type) {
                    request.input(input.name, input.type, input.value);
                } else {
                    request.input(input.name, input.value);
                }
            })
        }

        if (outputs && outputs.length > 0) {
            outputs.forEach((output) => {
                if (output.value) {
                    request.output(output.name, output.type, output.value);
                } else {
                    request.output(output.name, output.type);
                }
            })
        }

        const result = await request.execute(spName);

        if (this.options.debug) {
            this.logger.debug(' execSP: RESULT: ' + JSON.stringify({ spName: spName, result: result }));
        }
        return result;
    }
}
