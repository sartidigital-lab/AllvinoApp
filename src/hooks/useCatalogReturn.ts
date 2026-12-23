import { useEffect, useState } from 'react';
import { readCatalogReturn } from '@/lib/catalog/browsingState';

export function useCatalogReturn(productId?: string) {
  const [href, setHref] = useState('/catalogo');
  useEffect(() => {
    const snapshot = productId && readCatalogReturn();
    setHref(snapshot && snapshot.productId === productId ? snapshot.href : '/catalogo');
  }, [productId]);
  return href;
}
