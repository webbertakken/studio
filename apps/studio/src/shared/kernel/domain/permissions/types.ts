/** Valid permission roles in the platform */
export type PermissionRole = 'admin' | 'creator' | 'alpha-tester' | 'test-account'

/** Scope target for a permission — '*' for global, game ID for alpha testers, project ID for creators */
export type PermissionScope = string
