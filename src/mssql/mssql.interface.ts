import {config, ConnectionPool, ISqlType} from "mssql";
import {ModuleMetadata, Type} from "@nestjs/common";

export interface OnMssqlPoolInit {
    onMssqlPoolInit(pool: ConnectionPool): any;
}

export interface MssqlConfig extends config {
    debug?: boolean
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
