import { join } from "node:path";

/**
 * Resolves a tenant-supplied relative path under baseDir.
 * BUG: Allows `../` path traversal, null bytes, and absolute path escapes!
 */
export function resolveTenantFilePath(baseDir, userPath) {
  return join(baseDir, userPath);
}
