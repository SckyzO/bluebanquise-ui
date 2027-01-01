import { useConfig } from '../../../config';
import { useSource } from '../../../data/source';
import { STORAGE_RANGE_MS, type StorageFree, type StorageUse } from '../../../data/storage';
import { usePolledQuery, type PolledAnswer } from '../../../data/usePolledQuery';

/** A disk does not fill in a minute, and the question covers 7 days. */
const REFRESH_MS = 300_000;

/** How full the file systems are; nothing is asked on a site without the expression. */
export function useStorageUsed(): PolledAnswer<StorageUse> {
  const source = useSource();
  const expression = useConfig().kpis.storageUsed;
  return usePolledQuery(
    expression === null ? null : `storageUsed/${expression}`,
    STORAGE_RANGE_MS,
    false,
    null,
    ({ end, signal }) => source.queryStorageUsed({ end, signal }),
    () => null,
    REFRESH_MS
  );
}

/** The bytes left of each, which a site may leave out. */
export function useStorageFree(): PolledAnswer<StorageFree> {
  const source = useSource();
  const expression = useConfig().kpis.storageFree;
  return usePolledQuery(
    expression === null ? null : `storageFree/${expression}`,
    STORAGE_RANGE_MS,
    false,
    null,
    ({ end, signal }) => source.queryStorageFree({ end, signal }),
    () => null,
    REFRESH_MS
  );
}
