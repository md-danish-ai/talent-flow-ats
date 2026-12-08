"use client";

import React, { useState } from "react";
import { api } from "@lib/api/base";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@components/ui-elements/Table";
import {
  Users,
  Eye,
  Mail,
  Pencil,
  FileText,
  Plus,
  PhoneCall,
  FileSpreadsheet,
} from "lucide-react";
import { MainCard } from "@components/ui-cards/MainCard";
import Link from "next/link";
import { Button } from "@components/ui-elements/Button";
import { getUsersByRole, toggleUserStatus } from "@lib/api/auth";
import { downloadUserDetailsExcel } from "@lib/api/user-details";
import { toast } from "@lib/toast";
import { UserListResponse, UserDetails } from "@types";
import { Badge } from "@components/ui-elements/Badge";
import { Switch } from "@components/ui-elements/Switch";
import { Typography } from "@components/ui-elements/Typography";
import { Modal } from "@components/ui-elements/Modal";
import { SignUpForm } from "@features/authforms/SignUpForm";
import { UpdateAccountInfoForm } from "@features/user-details/UpdateAccountInfoForm";
import { ListingFiltersDrawer } from "@components/ui-elements/ListingFiltersDrawer";
import { Pagination } from "@components/ui-elements/Pagination";
import { cn, getTodayISODate, getYesterdayISODate } from "@lib/utils";
import { Avatar } from "@components/ui-elements/Avatar";
import { useDepartments } from "@hooks/api/departments/use-departments";
import { useClassifications } from "@hooks/api/classifications/use-classifications";
import { SelectDropdown } from "@components/ui-elements/SelectDropdown";
import { EmptyState } from "@components/ui-elements/EmptyState";
import { CopyableText } from "@components/ui-elements/CopyableText";
import { TableIconButton } from "@components/ui-elements/TableIconButton";
import { SimpleTableSkeleton } from "@components/ui-skeleton/SimpleTableSkeleton";
import { useListing } from "@hooks/useListing";
import { ListingTransition } from "@components/ui-elements/ListingTransition";
import { ListingHeaderActions } from "@components/ui-elements/ListingHeaderActions";
import { Tooltip } from "@components/ui-elements/Tooltip";

interface UserListingProps {
  initialData?: {
    data: UserListResponse[];
    pagination: {
      total_records: number;
      total_pages: number;
      current_page: number;
      per_page: number;
      has_next: boolean;
      has_previous: boolean;
    };
  };
}

export function UserListing({ initialData }: UserListingProps) {
  // Hook for standardized listing
  const {
    data: users,
    isLoading: loading,
    isBackgroundLoading,
    totalItems,
    totalPages,
    currentPage,
    pageSize,
    filters,
    activeFiltersCount,
    handleSingleFilterChange,
    handlePageChange,
    handlePageSizeChange,
    resetFilters,
    refresh,
  } = useListing<
    UserListResponse,
    {
      search: string;
      department_id: string;
      test_level_id: string;
      status: string;
      date: { range?: { from?: string; to?: string }; label?: string } | null;
    }
  >({
    // Adaptation for getUsersByRole
    fetchFn: (params) => getUsersByRole("user", params),
    initialFilters: {
      search: "",
      department_id: "all",
      test_level_id: "all",
      status: "all",
      date: { label: "All Time" },
    },
    initialData: initialData?.data,
    initialTotalItems: initialData?.pagination?.total_records,
    filterMapping: (f) => {
      let dateFrom = f.date?.range?.from;
      let dateTo = f.date?.range?.to;

      if (!dateFrom && !dateTo) {
        if (f.date?.label === "Today") {
          dateFrom = getTodayISODate();
          dateTo = getTodayISODate();
        } else if (f.date?.label === "Yesterday") {
          dateFrom = getYesterdayISODate();
          dateTo = getYesterdayISODate();
        }
      }

      return {
        search: f.search || undefined,
        department_id:
          f.department_id === "all" ? undefined : Number(f.department_id),
        test_level_id:
          f.test_level_id === "all" ? undefined : Number(f.test_level_id),
        status: f.status !== "all" ? f.status : undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      };
    },
    toastMessage: "Candidate list refreshed successfully",
  });

  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [downloadingUserId, setDownloadingUserId] = useState<number | null>(
    null,
  );
  const [isExportingAll, setIsExportingAll] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserListResponse | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  const { data: relationsRes } = useClassifications({
    type: "family_relation",
    is_active: true,
  });

  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [assigningUser, setAssigningUser] = useState<UserListResponse | null>(
    null,
  );
  const [selectedRelation, setSelectedRelation] = useState("");
  const [isAssigning, setIsAssigning] = useState(false);

  const handleAssignEmergency = async (user: UserListResponse) => {
    setAssigningUser(user);
    setSelectedRelation("");
    setIsAssigning(true);
    setIsAssignModalOpen(true);
    try {
      const res = await api.get<UserDetails>(
        `/user-details/get-user-details/${user.id}`,
      );
      if (res?.assigned_emergency_relation) {
        setSelectedRelation(res.assigned_emergency_relation);
      }
    } catch (err) {
      console.error("Error fetching user emergency relation:", err);
    } finally {
      setIsAssigning(false);
    }
  };

  const handleSaveEmergencyRelation = async () => {
    if (!assigningUser) return;
    setIsAssigning(true);
    try {
      await api.post("/user-details/assign-emergency-relation", {
        user_id: assigningUser.id,
        relation_code: selectedRelation,
      });
      setIsAssignModalOpen(false);
      void refresh();
    } catch (err) {
      console.error("Error saving emergency relation:", err);
    } finally {
      setIsAssigning(false);
    }
  };

  const handleToggleStatus = async (user: UserListResponse) => {
    setTogglingId(user.id);
    try {
      await toggleUserStatus(user.id, !user.is_active);
      void refresh();
    } catch (error) {
      console.error("Toggle failed:", error);
    } finally {
      setTogglingId(null);
    }
  };

  const handleEditUser = (user: UserListResponse) => {
    setEditingUser(user);
    setIsEditModalOpen(true);
  };

  const handleDownloadSingleExcel = async (user: UserListResponse) => {
    setDownloadingUserId(user.id);
    try {
      const safeName = (user.username || "candidate")
        .trim()
        .replace(/\s+/g, "_");
      const fallbackFilename = user.mobile
        ? `${safeName}_${user.mobile}_user_details.xlsx`
        : `${safeName}_user_details.xlsx`;
      await downloadUserDetailsExcel({
        user_id: user.id,
        fallbackFilename,
      });
      toast.success(`Downloaded Excel details for ${user.username}`);
    } catch {
      toast.error("Failed to download user details Excel.");
    } finally {
      setDownloadingUserId(null);
    }
  };

  const handleExportAllExcel = async () => {
    setIsExportingAll(true);
    try {
      let dateFrom = filters.date?.range?.from;
      let dateTo = filters.date?.range?.to;
      if (!dateFrom && !dateTo) {
        if (filters.date?.label === "Today") {
          dateFrom = getTodayISODate();
          dateTo = getTodayISODate();
        } else if (filters.date?.label === "Yesterday") {
          dateFrom = getYesterdayISODate();
          dateTo = getYesterdayISODate();
        }
      }
      await downloadUserDetailsExcel({
        search: filters.search || undefined,
        department_id:
          filters.department_id === "all"
            ? undefined
            : Number(filters.department_id),
        test_level_id:
          filters.test_level_id === "all"
            ? undefined
            : Number(filters.test_level_id),
        status: filters.status !== "all" ? filters.status : undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      });
      toast.success("Users & User Details Excel exported successfully.");
    } catch {
      toast.error("Failed to export users Excel.");
    } finally {
      setIsExportingAll(false);
    }
  };

  // Fetch departments and levels
  const { data: allDepartments = [] } = useDepartments({ is_active: true });
  const classificationQuery = useClassifications({
    type: "exam_level",
    is_active: true,
  });
  const allLevels = classificationQuery.data?.data || [];

  return (
    <>
      <MainCard
        icon={<Users size={18} />}
        title="Users"
        subtitle="Manage registered users, candidates, account credentials, and roles."
        action={
          <div className="flex items-center gap-3">
            <ListingHeaderActions
              isLoading={loading}
              isBackgroundLoading={isBackgroundLoading}
              totalItems={totalItems}
              itemLabel="Users"
              onRefresh={refresh}
              onToggleFilter={() => setIsFilterOpen(!isFilterOpen)}
              isFilterOpen={isFilterOpen}
              activeFiltersCount={activeFiltersCount}
            />
            <Tooltip content="Download All User Details (Excel)" side="top">
              <Button
                variant="outline"
                color="success"
                size="sm"
                startIcon={<FileSpreadsheet size={15} />}
                isLoading={isExportingAll}
                onClick={handleExportAllExcel}
              >
                Export Excel
              </Button>
            </Tooltip>
            <Tooltip content="Add Candidate" side="top">
              <Button
                variant="action"
                color="primary"
                size="rounded-icon"
                animate="scale"
                iconAnimation="rotate-90"
                onClick={() => setIsAddModalOpen(true)}
              >
                <Plus size={20} />
              </Button>
            </Tooltip>
          </div>
        }
        bodyClassName="p-0 flex flex-row items-stretch w-full"
      >
        <div
          className={cn(
            "flex-1 flex flex-col min-w-0",
            isFilterOpen && "border-r border-border/50",
          )}
        >
          <ListingTransition
            isLoading={loading}
            isBackgroundLoading={isBackgroundLoading}
          >
            <div className="flex-1 overflow-x-auto w-full h-full flex flex-col">
              <Table aria-label="Candidates list table">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[80px] text-center">
                      Sr. No.
                    </TableHead>
                    <TableHead>Candidate Profile</TableHead>
                    <TableHead>Mobile</TableHead>
                    <TableHead className="text-center">
                      Department / Exam Level
                    </TableHead>
                    <TableHead className="text-center">
                      Attempt Status
                    </TableHead>
                    <TableHead className="text-center">
                      Account Status
                    </TableHead>
                    <TableHead className="text-center">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <SimpleTableSkeleton
                      rowCount={pageSize}
                      columnCount={7}
                      columnWidths={[
                        "w-[80px] text-center py-4",
                        "py-4",
                        "py-4",
                        "text-center py-4",
                        "text-center py-4",
                        "py-4 text-center",
                        "py-4 text-center",
                      ]}
                    />
                  ) : users.length === 0 ? (
                    <EmptyState
                      colSpan={7}
                      variant="search"
                      title="No candidates found"
                      description="We couldn't find any candidates matching your criteria. Try adjusting your search."
                    />
                  ) : (
                    users.map((row, idx) => (
                      <TableRow key={row.id}>
                        <TableCell className="font-medium text-center align-middle py-3 text-slate-600 dark:text-white">
                          {String(
                            (currentPage - 1) * pageSize + idx + 1,
                          ).padStart(2, "0")}
                        </TableCell>
                        <TableCell className="align-middle py-3">
                          <div className="flex items-center gap-3">
                            <div className="relative">
                              <Avatar
                                name={row.username}
                                variant="brand"
                                size="sm"
                              />
                              {row.is_interview_submitted ||
                              row.assignment?.is_attempted ||
                              (row.process_status === "submitted" &&
                                !row.assignment?.has_started) ? (
                                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-green-500 border-2 border-white dark:border-slate-950 rounded-full shadow-sm" />
                              ) : row.process_status === "inprogress" ||
                                row.assignment?.has_started ? (
                                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-orange-500 border-2 border-white dark:border-slate-950 rounded-full animate-pulse shadow-sm" />
                              ) : row.process_status === "ready" &&
                                !row.assignment?.has_started ? (
                                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-blue-500 border-2 border-white dark:border-slate-950 rounded-full shadow-sm" />
                              ) : row.process_status === "expired" ? (
                                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-red-500 border-2 border-white dark:border-slate-950 rounded-full shadow-sm" />
                              ) : (
                                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-amber-500 border-2 border-white dark:border-slate-950 rounded-full shadow-sm" />
                              )}
                            </div>
                            <div className="flex flex-col">
                              <div className="flex items-center gap-3">
                                <span className="font-bold text-slate-950 dark:text-white tracking-tight text-[13px] whitespace-nowrap">
                                  {row.username || "Unknown Candidate"}
                                </span>
                                {row.is_reinterview ? (
                                  <Badge
                                    variant="outline"
                                    color="violet"
                                    animate="pulse"
                                    shape="square"
                                  >
                                    RETURNING
                                  </Badge>
                                ) : (
                                  <Badge
                                    variant="outline"
                                    color="success"
                                    animate="pulse"
                                    shape="square"
                                  >
                                    NEW
                                  </Badge>
                                )}
                              </div>
                              <CopyableText
                                value={row.email || "-"}
                                className="text-slate-500 dark:text-slate-300 font-medium italic mt-0.5"
                                title="Copy Email"
                              >
                                <Mail size={11} />
                                <span className="text-[11px] truncate max-w-[150px]">
                                  {row.email || "-"}
                                </span>
                              </CopyableText>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="align-middle py-3">
                          <CopyableText
                            value={row.mobile || ""}
                            className="inline-flex text-[12px] font-medium tracking-tight text-slate-800 dark:text-slate-200 group-hover:text-brand-primary transition-colors hover:text-brand-primary dark:hover:text-brand-primary"
                            title="Copy Phone Number"
                          >
                            <span className="mb-[1px]">{row.mobile}</span>
                          </CopyableText>
                        </TableCell>
                        <TableCell className="align-middle py-3 text-center">
                          <div className="flex flex-col items-center gap-1">
                            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 uppercase tracking-tight">
                              {row.department_name ||
                                row.assignment?.department_name ||
                                "N/A"}
                            </span>
                            {row.requires_interview !== false && (
                              <Badge
                                color="primary"
                                shape="square"
                                variant="outline"
                              >
                                {row.assignment?.test_level_name ||
                                  row.test_level_name ||
                                  "N/A"}
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="align-middle py-3 text-center">
                          {row.is_interview_submitted ||
                          row.assignment?.is_attempted ||
                          (row.process_status === "submitted" &&
                            !row.assignment?.has_started) ? (
                            <Badge
                              variant="outline"
                              color="success"
                              animate="pulse"
                              shape="square"
                            >
                              SUBMITTED
                            </Badge>
                          ) : row.process_status === "inprogress" ||
                            row.assignment?.has_started ? (
                            <Badge
                              variant="outline"
                              color="primary"
                              animate="pulse"
                              shape="square"
                            >
                              IN PROGRESS
                            </Badge>
                          ) : row.process_status === "ready" ? (
                            <Badge
                              variant="outline"
                              color="blue"
                              animate="pulse"
                              shape="square"
                            >
                              READY
                            </Badge>
                          ) : row.process_status === "expired" ? (
                            <Badge
                              variant="outline"
                              color="error"
                              shape="square"
                            >
                              EXPIRED
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              shape="square"
                              color="warning"
                            >
                              PENDING
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="align-middle py-3">
                          <div className="flex flex-col items-center justify-center gap-1.5">
                            <Switch
                              checked={row.is_active}
                              onChange={() => handleToggleStatus(row)}
                              size="sm"
                              disabled={togglingId === row.id}
                            />
                            <Badge
                              variant="outline"
                              shape="square"
                              color={row.is_active ? "success" : "error"}
                            >
                              {row.is_active ? "Enabled" : "Disabled"}
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell className="align-middle py-3">
                          <div className="flex items-center justify-center gap-2">
                            <TableIconButton
                              iconColor="amber"
                              btnSize="sm"
                              animate="scale"
                              title="Assign Emergency Contact"
                              onClick={() => handleAssignEmergency(row)}
                            >
                              <PhoneCall size={16} />
                            </TableIconButton>

                            <TableIconButton
                              iconColor="blue"
                              btnSize="sm"
                              animate="scale"
                              title="Edit Basic Info"
                              onClick={() => handleEditUser(row)}
                            >
                              <Pencil size={16} />
                            </TableIconButton>

                            <Link
                              href={
                                row.is_details_submitted
                                  ? `/admin/management/users/view-details/${row.id}`
                                  : "#"
                              }
                              passHref
                              onClick={(e) =>
                                !row.is_details_submitted && e.preventDefault()
                              }
                            >
                              <TableIconButton
                                iconColor="brand"
                                btnSize="sm"
                                animate="scale"
                                title={
                                  row.is_details_submitted
                                    ? "View Details"
                                    : "Details Not Submitted"
                                }
                                disabled={!row.is_details_submitted}
                              >
                                <Eye size={16} />
                              </TableIconButton>
                            </Link>

                            <Link
                              href={
                                row.is_details_submitted
                                  ? `/admin/management/users/update-details/${row.id}`
                                  : "#"
                              }
                              passHref
                              onClick={(e) =>
                                !row.is_details_submitted && e.preventDefault()
                              }
                            >
                              <TableIconButton
                                iconColor="violet"
                                btnSize="sm"
                                animate="scale"
                                title={
                                  row.is_details_submitted
                                    ? "Edit Recruitment Form"
                                    : "Details Not Submitted"
                                }
                                disabled={!row.is_details_submitted}
                              >
                                <FileText size={16} />
                              </TableIconButton>
                            </Link>

                            <TableIconButton
                              iconColor="green"
                              btnSize="sm"
                              animate="scale"
                              title="Download User Details (Excel)"
                              isLoading={downloadingUserId === row.id}
                              onClick={() => handleDownloadSingleExcel(row)}
                            >
                              <FileSpreadsheet size={16} />
                            </TableIconButton>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
            {!loading && users.length > 0 && (
              <div className="border-t border-border bg-slate-50/30 dark:bg-slate-900/30">
                <Pagination
                  currentPage={currentPage}
                  totalPages={totalPages}
                  totalItems={totalItems}
                  pageSize={pageSize}
                  onPageChange={handlePageChange}
                  onPageSizeChange={handlePageSizeChange}
                />
              </div>
            )}
          </ListingTransition>
        </div>

        <ListingFiltersDrawer
          isOpen={isFilterOpen}
          onClose={() => setIsFilterOpen(false)}
          registryKey="management-user-filters"
          filters={filters}
          onFilterChange={handleSingleFilterChange}
          onReset={resetFilters}
          isLoading={loading}
          dynamicOptions={{
            department_id: [
              { id: "all", label: "All Departments" },
              ...allDepartments.map((dept) => ({
                id: String(dept.id),
                label: dept.name,
              })),
            ],
            test_level_id: [
              { id: "all", label: "All Levels" },
              ...allLevels.map((lvl) => ({
                id: String(lvl.id),
                label: lvl.name,
              })),
            ],
          }}
        />
      </MainCard>

      <Modal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title="Add New Candidate"
      >
        <div className="p-1 pb-4">
          <SignUpForm
            onSuccess={() => {
              setIsAddModalOpen(false);
              void refresh();
            }}
          />
        </div>
      </Modal>
      <Modal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        title="Edit Candidate Information"
      >
        <div className="p-1 pb-4">
          {editingUser && (
            <UpdateAccountInfoForm
              userId={editingUser.id}
              initialData={{
                username: editingUser.username ?? undefined,
                mobile: editingUser.mobile ?? undefined,
                email: editingUser.email ?? undefined,
                test_level_id: editingUser.test_level_id ?? "",
                department_id: editingUser.department_id ?? "",
              }}
              onSuccess={() => {
                setIsEditModalOpen(false);
                void refresh();
              }}
            />
          )}
        </div>
      </Modal>
      <Modal
        isOpen={isAssignModalOpen}
        onClose={() => setIsAssignModalOpen(false)}
        title={`Assign Emergency Relation`}
        className="!max-w-md"
      >
        <div className="space-y-4">
          {assigningUser?.username && (
            <Typography
              variant="body1"
              className="pt-1 pb-3 font-semibold block"
            >
              Candidate: {assigningUser.username}
            </Typography>
          )}
          <div className="space-y-1.5">
            <label className="text-sm font-semibold text-muted-foreground block">
              Relation Group
            </label>
            <SelectDropdown
              options={[
                { id: "", label: "Remove Custom Relation (Use default)" },
                ...(relationsRes?.data || [])
                  .filter(
                    (r: { code: string; name: string }) =>
                      r.code !== "FATHER" && r.code !== "MOTHER",
                  )
                  .map((r: { code: string; name: string }) => ({
                    id: r.code,
                    label: r.name,
                  })),
              ]}
              value={selectedRelation}
              onChange={(val: string | number | null) =>
                setSelectedRelation(String(val))
              }
              placeholder="Select Relation"
              isLoading={relationsRes === undefined}
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button
              variant="outline"
              color="primary"
              onClick={() => setIsAssignModalOpen(false)}
              disabled={isAssigning}
            >
              Cancel
            </Button>
            <Button
              color="primary"
              onClick={handleSaveEmergencyRelation}
              isLoading={isAssigning}
              disabled={isAssigning}
            >
              Save Relation
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
