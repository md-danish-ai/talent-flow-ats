"use client";

import React, { useState } from "react";
import { Modal } from "@components/ui-elements/Modal";
import { Button } from "@components/ui-elements/Button";
import { CheckCheck, RotateCcw, Info } from "lucide-react";
import { markManualSyncStatus } from "@lib/api/sync";
import { toast } from "@lib/toast";

export interface ManualSyncTarget {
  userIds: number[];
  isSynced: boolean;
  candidateName?: string;
}

interface ManualSyncConfirmModalProps {
  target: ManualSyncTarget | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function ManualSyncConfirmModal({
  target,
  onClose,
  onSuccess,
}: ManualSyncConfirmModalProps) {
  const [loading, setLoading] = useState(false);

  const isMarkingSynced = target?.isSynced ?? true;
  const count = target?.userIds.length ?? 0;
  const subjectLabel =
    count === 1 && target?.candidateName
      ? target.candidateName
      : `${count} selected candidate(s)`;

  const handleConfirm = async () => {
    if (!target || target.userIds.length === 0) return;
    try {
      setLoading(true);
      const res = await markManualSyncStatus(target.userIds, target.isSynced);
      toast.success(
        target.isSynced
          ? `Manually marked ${res.updated_count} candidate(s) as Completed Sync.`
          : `Manually marked ${res.updated_count} candidate(s) as Pending Sync.`,
      );
      onSuccess();
      onClose();
    } catch {
      toast.error("Failed to update manual sync status.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={Boolean(target)}
      onClose={() => {
        if (!loading) onClose();
      }}
      title={
        isMarkingSynced ? "Confirm Manual Sync Mark" : "Mark as Pending Sync"
      }
      className="max-w-md"
    >
      <div className="flex flex-col items-center text-center p-2">
        <div
          className={
            isMarkingSynced
              ? "w-14 h-14 bg-emerald-100 dark:bg-emerald-900/30 rounded-full flex items-center justify-center mb-4"
              : "w-14 h-14 bg-amber-100 dark:bg-amber-900/30 rounded-full flex items-center justify-center mb-4"
          }
        >
          {isMarkingSynced ? (
            <CheckCheck
              className="text-emerald-600 dark:text-emerald-400"
              size={28}
            />
          ) : (
            <RotateCcw
              className="text-amber-600 dark:text-amber-400"
              size={28}
            />
          )}
        </div>

        <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 mb-1">
          {isMarkingSynced
            ? "Mark Sync as Completed?"
            : "Move Back to Pending Sync?"}
        </h3>

        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
          {isMarkingSynced ? "You are marking " : "You are resetting "}
          <span className="font-bold text-slate-800 dark:text-slate-100">
            {subjectLabel}
          </span>{" "}
          {isMarkingSynced
            ? "as Completed Sync manually."
            : "to Pending Sync."}
        </p>

        <div className="w-full text-left bg-slate-50 dark:bg-slate-900/60 rounded-xl p-3.5 border border-border mb-5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <Info size={15} className="text-brand-primary mt-0.5 shrink-0" />
          <span>
            {isMarkingSynced
              ? "This updates the candidate sync status directly in the database without sending an API request to ArcCRM, and records a manual audit log."
              : "This sets the candidate sync status back to Pending so they can be synced again manually or via the ArcCRM sync job."}
          </span>
        </div>

        <div className="flex items-center justify-end gap-2.5 w-full">
          <Button
            variant="outline"
            color="default"
            size="sm"
            onClick={onClose}
            disabled={loading}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            color={isMarkingSynced ? "success" : "warning"}
            size="sm"
            isLoading={loading}
            onClick={handleConfirm}
          >
            {isMarkingSynced
              ? `Confirm Manual Sync${count > 1 ? ` (${count})` : ""}`
              : `Mark Pending${count > 1 ? ` (${count})` : ""}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
