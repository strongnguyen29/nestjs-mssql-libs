import { Module, DynamicModule, Provider} from "@nestjs/common";
import { config } from "mssql";
import { createOptionProvider } from "./mssql.provider";
import { MssqlService } from "./mssql.service";
import {MssqlConfig, MssqlModuleAsyncOptions, MssqlOptionFactory} from "./mssql.interface";
import {MSSQL_POOL_OPTIONS} from "./mssql.constants";

@Module({})
export class MssqlModule {

    static register(options: MssqlConfig): DynamicModule {
        const optionProvider = createOptionProvider(options);
        return {
            module: MssqlModule,
            providers: [optionProvider, MssqlService],
            exports: [MssqlService],
        };
    }

    static registerAsync(options: MssqlModuleAsyncOptions): DynamicModule {
        return {
            module: MssqlModule,
            imports: options.imports ?? [],
            providers: [...this.createAsyncProviders(options), MssqlService],
            exports: [MssqlService],
        };
    }

    private static createAsyncProviders(
        options: MssqlModuleAsyncOptions,
    ): Provider[] {
        if (options.useExisting || options.useFactory) {
            return [this.createAsyncOptionsProvider(options)];
        }
        if (!options.useClass) {
            throw new Error('MssqlModule.registerAsync requires one of: useFactory, useClass, or useExisting');
        }
        return [
            this.createAsyncOptionsProvider(options),
            {
                provide: options.useClass,
                useClass: options.useClass,
            },
        ];
    }

    private static createAsyncOptionsProvider(
        options: MssqlModuleAsyncOptions,
    ): Provider {
        if (options.useFactory) {
            return {
                provide: MSSQL_POOL_OPTIONS,
                useFactory: options.useFactory,
                inject: options.inject ?? [],
            };
        }
        const factoryToken = options.useExisting ?? options.useClass;
        if (!factoryToken) {
            throw new Error('MssqlModule.registerAsync requires one of: useFactory, useClass, or useExisting');
        }
        return {
            provide: MSSQL_POOL_OPTIONS,
            useFactory: async (optionsFactory: MssqlOptionFactory) =>
                await optionsFactory.createMssqlConnectOptions(),
            inject: [factoryToken],
        };
    }
}
