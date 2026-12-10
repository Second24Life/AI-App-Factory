/**
 * True when `path` is a safe tree key: relative, POSIX separators,
 * no empty / `.` / `..` segments. Consumers that write a tree to disk should
 * reject anything else to avoid escaping the output directory.
 */
export function isSafeTreePath(path: string): boolean {
  if (path.length === 0 || path.startsWith('/') || path.includes('\\') || /^[A-Za-z]:/.test(path)) {
    return false;
  }
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}
