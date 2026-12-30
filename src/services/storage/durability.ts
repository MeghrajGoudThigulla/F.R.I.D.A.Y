// F.R.I.D.A.Y - IndexedDB / Storage Durability & Eviction Protection
// Calls navigator.storage.persist() and estimates quota usage so candidates know when to export backups.

export interface StorageDurabilityStatus {
  supported: boolean;
  isPersisted: boolean;
  usageBytes: number;
  quotaBytes: number;
  usagePercent: number;
  showEvictionWarning: boolean;
}

export function shouldShowEvictionWarning(
  status: Pick<StorageDurabilityStatus, 'supported' | 'isPersisted'>
): boolean {
  return status.supported && !status.isPersisted;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export async function requestPersistentStorage(): Promise<StorageDurabilityStatus> {
  const storage = globalThis.navigator?.storage;
  if (!storage) {
    return {
      supported: false,
      isPersisted: false,
      usageBytes: 0,
      quotaBytes: 0,
      usagePercent: 0,
      showEvictionWarning: false,
    };
  }

  let isPersisted = false;
  try {
    if (typeof storage.persisted === 'function') {
      isPersisted = await storage.persisted();
    }
    if (!isPersisted && typeof storage.persist === 'function') {
      isPersisted = await storage.persist();
    }
  } catch {
    isPersisted = false;
  }

  let usageBytes = 0;
  let quotaBytes = 0;
  try {
    if (typeof storage.estimate === 'function') {
      const estimate = await storage.estimate();
      usageBytes = Number(estimate.usage ?? 0);
      quotaBytes = Number(estimate.quota ?? 0);
    }
  } catch {
    usageBytes = 0;
    quotaBytes = 0;
  }

  const usagePercent = quotaBytes > 0 ? Math.min(100, Math.round((usageBytes / quotaBytes) * 100)) : 0;
  return {
    supported: true,
    isPersisted,
    usageBytes,
    quotaBytes,
    usagePercent,
    showEvictionWarning: shouldShowEvictionWarning({ supported: true, isPersisted }),
  };
}
