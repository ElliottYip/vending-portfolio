export declare function filesOf(soon: boolean): string[];
export declare function digest(data: Uint8Array | string): string;
export declare function digestOf(file: string): string | null;
export declare function readRecord(root: string): any;
export declare function canIsCurrent(root: string, slug: string, kept: unknown, code: string, mark: string, soon: boolean): boolean;
export declare function outOfDate(root: string, loaded?: unknown): string[];
export declare function pictureIsCurrent(entry: unknown): boolean;
export declare function drawPicture(root: string, slug: string, render: () => Promise<{ still: Uint8Array; turn?: Uint8Array }>): Promise<boolean>;
