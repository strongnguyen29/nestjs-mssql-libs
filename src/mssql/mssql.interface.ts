import { config, ISqlType } from "mssql";
import {ModuleMetadata, Type} from "@nestjs/common";

export interface MssqlConfig extends config {
    debug?: boolean;
    /**
     * Optional callback returning extra fields to merge into every log payload
     * (start/info/done/error) of `execSP`. Useful for attaching `traceId`,
     * `requestId`, `userId`, etc. — typically from AsyncLocalStorage.
     *
     * If the callback throws, the error is logged with phase `context_error`
     * and execSP continues with only the auto-generated `traceId`.
     */
    contextProvider?: () => Record<string, unknown>;
}

export interface MssqlOptionFactory {
    createMssqlConnectOptions(): | Promise<MssqlConfig> | MssqlConfig;
}

export interface MssqlModuleAsyncOptions extends Pick<ModuleMetadata, 'imports'> {
    useExisting?: Type<MssqlOptionFactory>;
    useClass?: Type<MssqlOptionFactory>;
    useFactory?: (...args: any[]) => Promise<MssqlConfig> | MssqlConfig;
    inject?: any[];
}

export type MssqlRequestInput = {
    name: string,
    type?: (() => ISqlType) | ISqlType,
    value: any
}

export type MssqlRequestOutput = {
    name: string,
    type: (() => ISqlType) | ISqlType,
    value?: any
}
