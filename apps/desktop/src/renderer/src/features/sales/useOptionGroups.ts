import { useCallback, useEffect, useState } from 'react';
import { groupsForProduct, type OptionGroup, type Product } from '@pos/shared-types';

/** Nhóm tuỳ chọn món (size, topping…) — tải lại mỗi khi quay về màn hình (có thể vừa sửa ở màn Sản phẩm). */
export function useOptionGroups(active: boolean) {
  const [groups, setGroups] = useState<OptionGroup[]>([]);

  const load = useCallback(async () => {
    try {
      setGroups(await window.pos.options.list());
    } catch {
      /* không tải được thì bán như món không có tuỳ chọn */
    }
  }, []);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  return useCallback((product: Pick<Product, 'id' | 'categoryId'>) => groupsForProduct(groups, product), [groups]);
}
