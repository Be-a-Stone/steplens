import pkg from "../package.json";

/** 当前移动端版本号：单一来源为 apps/mobile/package.json 的 version 字段。 */
export const APP_VERSION: string = pkg.version;
