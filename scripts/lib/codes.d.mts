export declare const SHELVES: string;
export declare const PER_SHELF: number;
export declare function shelfCounts(count: number): number[];
export declare function assignCodes<T extends { visibility: string }>(registry: T[]): (T & { code: string; series: number; total: number })[];
export declare function countWord(n: number): string;
export declare function printed(code: string, copy: object, strings: object, soon?: boolean, design?: string): string;
export declare function machineMark(site: object, count: number): string;
