import { Provider } from "@nestjs/common";
import { MSSQL_POOL_OPTIONS } from "./mssql.constants";
import {MssqlConfig} from "./mssql.interface";

export function createOptionProvider(options: MssqlConfig): Provider<MssqlConfig> {
    return {
        provide: MSSQL_POOL_OPTIONS,
        useValue: options
    };
}
