export declare const PROJECT_SEARCH_PRIORITY: Readonly<{ EXACT_CODE: 0; CODE_PREFIX: 1; OTHER: 2 }>;
export declare function projectSearchPriority(projectCode: string | number | null | undefined, searchTerm: string | null | undefined): 0 | 1 | 2;
export declare function sortBySearchedProject<T>(
  items: T[],
  searchTerm: string | null | undefined,
  projectCodeOf?: (item: T) => string | number | null | undefined
): T[];
