export type JobRoleLike = { id: string; name: string; isOperational?: boolean };

export function isOffshoreJobRole(value: string | null | undefined): boolean;
export function jobRoleBaseName(value: string | null | undefined): string;
export function jobRoleBaseKey(value: string | null | undefined): string;
export function jobRoleFamilyName(value: string | null | undefined): string;
export function jobRoleFamilyKey(value: string | null | undefined): string;
export function groupJobRoles<T extends JobRoleLike>(jobRoles?: T[]): Array<T & { name: string; familyKey: string; roleIds: string[] }>;
export function groupJobRoleVariants<T extends JobRoleLike>(jobRoles?: T[]): Array<T & { name: string; baseKey: string; roleIds: string[] }>;
export function jobRoleVariantIds(jobRoles: JobRoleLike[] | undefined, jobRoleId: string | null | undefined): string[];
