/** 页面内列表筛选状态：菜单切换可恢复，浏览器刷新后自动清空。 */
type FilterSnapshot = Record<string, unknown>;

function cloneValue<T>(value: T): T {
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (Array.isArray(value)) return value.map((item) => cloneValue(item)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        cloneValue(item),
      ]),
    ) as T;
  }
  return value;
}

const state = new Map<string, FilterSnapshot>();

export function saveListFilterState<T extends FilterSnapshot>(
  key: string,
  value: T,
): void {
  state.set(key, cloneValue(value));
}

export function loadListFilterState<T extends FilterSnapshot>(
  key: string,
): T | undefined {
  const value = state.get(key);
  return value ? (cloneValue(value) as T) : undefined;
}

export function clearListFilterState(key: string): void {
  state.delete(key);
}
