export declare const MOST: number;
export declare const MOST_WITH_DRAFTS: number;
export interface RegistryEntry {
  slug: string;
  group?: string;
  visibility: 'public' | 'pending';
  comingSoon?: boolean;
  link?: string;
  site?: string;
  showStatus?: boolean;
  can: Record<string, unknown>;
}
export declare function loadContent(root: string): { site: any; registry: RegistryEntry[]; copy: any };
export declare function designOf(root: string, entry: { slug: string; can: object }): string;
export declare function artOf(root: string, slug: string): string | null;
