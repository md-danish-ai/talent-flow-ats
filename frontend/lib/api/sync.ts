import { api } from "./base";
import { ENDPOINTS } from "./endpoints";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export interface SyncJobStatus {
  job_id: string;
  status: "IN_PROGRESS" | "COMPLETED" | "FAILED";
  trigger_type: "MANUAL" | "CRON";
  total_records: number;
  completed_records: number;
  success_count: number;
  failed_count: number;
  progress_pct: number;
  created_at: string;
  updated_at: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// API Functions
// ─────────────────────────────────────────────────────────────────────────────

/** Start a batch sync for selected user IDs. Returns job_id immediately. */
export async function startBatchSync(
  userIds: number[],
): Promise<{ job_id: string; total_records: number; status: string }> {
  return api.post<{ job_id: string; total_records: number; status: string }>(
    ENDPOINTS.SYNC.START_BATCH,
    { user_ids: userIds },
    { silentSuccess: true },
  );
}

/** Start sync for all unsynced (is_synced=false) candidates. */
export async function startAllPendingSync(): Promise<{
  job_id: string;
  total_records: number;
  status: string;
}> {
  return api.post<{ job_id: string; total_records: number; status: string }>(
    ENDPOINTS.SYNC.START_ALL_PENDING,
    undefined,
    { silentSuccess: true },
  );
}

/** Poll this to get real-time progress of a running job. */
export async function getSyncJobStatus(
  jobId: string,
): Promise<SyncJobStatus | null> {
  return api
    .get<SyncJobStatus>(ENDPOINTS.SYNC.JOB_STATUS(jobId), { silentError: true })
    .catch(() => null);
}

/** Check on page load if any sync job is already in progress (page-refresh immunity). */
export async function getActiveSyncJob(): Promise<SyncJobStatus | null> {
  return api
    .get<SyncJobStatus>(ENDPOINTS.SYNC.ACTIVE_JOB, { silentError: true })
    .catch(() => null);
}

export interface ManualSyncStatusResponse {
  updated_count: number;
  is_synced: boolean;
  unsynced_count: number;
}

export interface SyncCounts {
  total_count: number;
  synced_count: number;
  pending_count: number;
  unsynced_count: number;
}

/** Get candidate counts across All, Completed Sync, and Pending Sync categories. */
export async function getSyncCounts(): Promise<SyncCounts> {
  const res = await api
    .get<Partial<SyncCounts>>(ENDPOINTS.SYNC.UNSYNCED_COUNT, {
      silentError: true,
    })
    .catch(() => null);
  return {
    total_count: res?.total_count ?? 0,
    synced_count: res?.synced_count ?? 0,
    pending_count: res?.pending_count ?? 0,
    unsynced_count: res?.unsynced_count ?? 0,
  };
}

/** Get count of candidates pending sync (for "Sync All Pending (45)" button badge). */
export async function getUnsyncedCount(): Promise<number> {
  const counts = await getSyncCounts();
  return counts.unsynced_count;
}

/** Manually mark one or more candidates as Synced or Pending without calling ArcCRM API. */
export async function markManualSyncStatus(
  userIds: number[],
  isSynced: boolean,
): Promise<ManualSyncStatusResponse> {
  return api.post<ManualSyncStatusResponse>(
    ENDPOINTS.SYNC.MANUAL_STATUS,
    { user_ids: userIds, is_synced: isSynced },
    { silentSuccess: true },
  );
}
