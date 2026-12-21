import type { Context } from '@deepseek-ai/cordis';
export declare const name = "maestro-full-scan-tool";
export declare const inject: readonly ['tools'];
export declare function apply(ctx: Context, config?: {
    rootPath?: string;
}): void;
