"""
Excel export builder for Users (role='user') + UserDetails.
Matches the visual styling of frontend/public/templates/sample_mcq_upload.xlsx.
"""

from __future__ import annotations

import io
import json
from datetime import date, datetime, time
from typing import Any, Optional

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, aliased

from app.classifications.models import Classification
from app.departments.models import Department
from app.paper_assignments.models import PaperAssignment
from app.user_details.models import UserDetail
from app.users.models import User
from app.utils.enums import ProcessStatus, RoleType

# (data_key, header_label, col_width, horizontal_align)
EXPORT_COLUMNS: list[tuple[str, str, float, str]] = [
    ("username", "Username", 24, "left"),
    ("mobile", "Mobile", 15, "center"),
    ("email", "Email", 28, "left"),
    ("test_level_name", "Test Level Name", 18, "left"),
    ("department_name", "Department Name", 20, "left"),
    ("role", "Role", 10, "center"),
    ("is_active", "Is Active", 13, "center"),
    ("process_status", "Process Status", 16, "center"),
    ("created_by", "Created By", 13, "center"),
    ("created_at", "Created At", 21, "center"),
    ("updated_at", "Updated At", 21, "center"),
    ("personal_details", "Personal Details", 48, "left"),
    ("additional_personal_details", "Additional Personal Details", 44, "left"),
    ("family_details", "Family Details", 44, "left"),
    ("source_of_information", "Source Of Information", 38, "left"),
    ("education_details", "Education Details", 48, "left"),
    ("work_experience_details", "Work Experience Details", 48, "left"),
    ("other_details", "Other Details", 40, "left"),
    ("emergency_contact_relation", "Emergency Contact Relation", 26, "left"),
    ("assigned_emergency_relation", "Assigned Emergency Relation", 26, "left"),
    ("is_submitted", "Is Submitted", 14, "center"),
    ("is_interview_submitted", "Is Interview Submitted", 22, "center"),
    ("is_reinterview", "Is Reinterview", 14, "center"),
    ("reinterview_date", "Reinterview Date", 18, "center"),
    ("is_synced", "Is Synced", 12, "center"),
    ("synced_at", "Synced At", 21, "center"),
    ("user_detail_updated_at", "User Detail Updated At", 23, "center"),
]

PROCESS_STATUS_LABELS: dict[str, str] = {
    "pending": "Pending",
    "ready": "Ready",
    "inprogress": "InProgress",
    "submitted": "Submitted",
    "expired": "Expired",
}

# Styles matching sample_mcq_upload.xlsx
HEADER_FILL = PatternFill(fill_type="solid", fgColor="00F96331")
HEADER_FONT = Font(name="Calibri", size=12, bold=True, color="00FFFFFF")
HEADER_BORDER = Border(
    left=Side(style="thin", color="00000000"),
    right=Side(style="thin", color="00000000"),
    top=Side(style="thin", color="00000000"),
    bottom=Side(style="thin", color="00000000"),
)
HEADER_ALIGNMENT = Alignment(horizontal="center", vertical="center", wrap_text=True)

BODY_FONT = Font(name="Calibri", size=11, bold=False, color="FF333333")
BODY_BORDER = Border(
    left=Side(style="thin", color="FFE2E8F0"),
    right=Side(style="thin", color="FFE2E8F0"),
    top=Side(style="thin", color="FFE2E8F0"),
    bottom=Side(style="thin", color="FFE2E8F0"),
)


def format_timestamp(value: Optional[datetime]) -> str:
    """Format timestamp as DD-MM-YYYY HH:MM:SS."""
    if not value:
        return ""
    return value.strftime("%d-%m-%Y %H:%M:%S")


def format_date_only(value: Optional[date | datetime]) -> str:
    """Format date as DD-MM-YYYY."""
    if not value:
        return ""
    return value.strftime("%d-%m-%Y")


def format_json_cell(value: Any) -> str:
    """Serialize JSON/JSONB values cleanly for Excel cells."""
    if value is None:
        return ""
    if isinstance(value, str):
        return value
    return json.dumps(value, ensure_ascii=False)


def format_process_status(value: Optional[str]) -> str:
    """Format process_status cleanly in Camel/Pascal case."""
    if not value:
        return ""
    key = value.strip().lower()
    return PROCESS_STATUS_LABELS.get(key, value.strip().title())


def _safe_parse_date(value: Optional[str]) -> Optional[date]:
    if not value or not isinstance(value, str):
        return None
    try:
        clean = value.strip().split(" ")[0]
        parts = clean.split("-")
        if len(parts) != 3:
            return None
        return date(int(parts[0]), int(parts[1]), int(parts[2]))
    except (ValueError, TypeError, IndexError):
        return None


def build_user_details_workbook(rows: list[dict[str, Any]]) -> bytes:
    """Build an .xlsx workbook styled identically to sample_mcq_upload.xlsx."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sheet1"
    ws.freeze_panes = "A2"

    # Header row
    ws.row_dimensions[1].height = 28
    for col_idx, (_, header, width, _) in enumerate(EXPORT_COLUMNS, start=1):
        cell = ws.cell(row=1, column=col_idx, value=header)
        cell.font = HEADER_FONT
        cell.fill = HEADER_FILL
        cell.border = HEADER_BORDER
        cell.alignment = HEADER_ALIGNMENT
        ws.column_dimensions[get_column_letter(col_idx)].width = width

    # Data rows
    for row_idx, row_data in enumerate(rows, start=2):
        for col_idx, (key, header, _, h_align) in enumerate(EXPORT_COLUMNS, start=1):
            val = row_data.get(key, row_data.get(header, ""))
            cell = ws.cell(row=row_idx, column=col_idx, value=val)
            cell.font = BODY_FONT
            cell.border = BODY_BORDER
            cell.alignment = Alignment(
                horizontal=h_align,
                vertical="top",
                wrap_text=True,
            )

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf.getvalue()


def generate_users_excel(
    db: Session,
    user_id: Optional[int] = None,
    search: Optional[str] = None,
    department_id: Optional[int] = None,
    test_level_id: Optional[int] = None,
    status: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
) -> tuple[bytes, str]:
    """
    Query role='user' users + user_details and build the Excel export.
    Returns (excel_bytes, filename).
    """
    UserDept = aliased(Department)
    UserLevel = aliased(Classification)
    AsgnDept = aliased(Department)
    AsgnLevel = aliased(Classification)

    asgn_subq = db.query(
        PaperAssignment.user_id,
        PaperAssignment.department_id,
        PaperAssignment.test_level_id,
        func.row_number()
        .over(
            partition_by=PaperAssignment.user_id,
            order_by=PaperAssignment.id.desc(),
        )
        .label("rn"),
    ).subquery()

    query = (
        db.query(
            User,
            UserDetail,
            UserDept.name.label("user_dept_name"),
            UserLevel.name.label("user_level_name"),
            AsgnDept.name.label("asgn_dept_name"),
            AsgnLevel.name.label("asgn_level_name"),
            asgn_subq.c.rn.label("asgn_rn"),
        )
        .outerjoin(UserDetail, User.id == UserDetail.user_id)
        .outerjoin(UserDept, User.department_id == UserDept.id)
        .outerjoin(UserLevel, User.test_level_id == UserLevel.id)
        .outerjoin(
            asgn_subq,
            (User.id == asgn_subq.c.user_id) & (asgn_subq.c.rn == 1),
        )
        .outerjoin(AsgnDept, asgn_subq.c.department_id == AsgnDept.id)
        .outerjoin(AsgnLevel, asgn_subq.c.test_level_id == AsgnLevel.id)
        .filter(User.role == RoleType.USER.value)
    )

    if user_id is not None:
        query = query.filter(User.id == user_id)
    else:
        if department_id:
            query = query.filter(
                or_(
                    User.department_id == department_id,
                    asgn_subq.c.department_id == department_id,
                )
            )
        if test_level_id:
            query = query.filter(
                or_(
                    User.test_level_id == test_level_id,
                    asgn_subq.c.test_level_id == test_level_id,
                )
            )
        if search:
            pattern = f"%{search}%"
            query = query.filter(
                or_(
                    User.username.ilike(pattern),
                    User.email.ilike(pattern),
                    User.mobile.ilike(pattern),
                )
            )
        range_from = _safe_parse_date(date_from)
        range_to = _safe_parse_date(date_to)
        if range_from:
            end_date_obj = range_to if range_to else range_from
            start_ts = datetime.combine(range_from, time.min)
            end_ts = datetime.combine(end_date_obj, time.max)
            query = query.filter(
                or_(
                    User.created_at.between(start_ts, end_ts),
                    UserDetail.reinterview_date.between(range_from, end_date_obj),
                )
            )
        if status and status != "all":
            if status == "pending":
                query = query.filter(
                    or_(
                        User.process_status == ProcessStatus.PENDING.value,
                        asgn_subq.c.rn.is_(None),
                    )
                )
            else:
                query = query.filter(User.process_status == status)

    records = query.order_by(User.id.desc()).all()

    rows: list[dict[str, Any]] = []
    single_user_label = None

    for (
        user,
        detail,
        user_dept_name,
        user_level_name,
        asgn_dept_name,
        asgn_level_name,
        _,
    ) in records:
        if user_id is not None:
            safe_name = (user.username or "candidate").strip().replace(" ", "_")
            safe_mobile = (user.mobile or "").strip()
            single_user_label = (
                f"{safe_name}_{safe_mobile}" if safe_mobile else safe_name
            )

        resolved_level = user_level_name or asgn_level_name or ""
        resolved_dept = user_dept_name or asgn_dept_name or ""

        rows.append(
            {
                "username": user.username or "",
                "mobile": user.mobile or "",
                "email": user.email or "",
                "test_level_name": resolved_level,
                "department_name": resolved_dept,
                "role": user.role or "user",
                "is_active": "Active" if user.is_active else "Inactive",
                "process_status": format_process_status(user.process_status),
                "created_by": user.created_by if user.created_by is not None else "",
                "created_at": format_timestamp(user.created_at),
                "updated_at": format_timestamp(user.updated_at),
                "personal_details": format_json_cell(
                    detail.personal_details if detail else None
                ),
                "additional_personal_details": format_json_cell(
                    detail.additional_personal_details if detail else None
                ),
                "family_details": format_json_cell(
                    detail.family_details if detail else None
                ),
                "source_of_information": format_json_cell(
                    detail.source_of_information if detail else None
                ),
                "education_details": format_json_cell(
                    detail.education_details if detail else None
                ),
                "work_experience_details": format_json_cell(
                    detail.work_experience_details if detail else None
                ),
                "other_details": format_json_cell(
                    detail.other_details if detail else None
                ),
                "emergency_contact_relation": (
                    detail.emergency_contact_relation or "" if detail else ""
                ),
                "assigned_emergency_relation": (
                    detail.assigned_emergency_relation or "" if detail else ""
                ),
                "is_submitted": bool(detail.is_submitted) if detail else False,
                "is_interview_submitted": (
                    bool(detail.is_interview_submitted) if detail else False
                ),
                "is_reinterview": bool(detail.is_reinterview) if detail else False,
                "reinterview_date": format_date_only(
                    detail.reinterview_date if detail else None
                ),
                "is_synced": bool(detail.is_synced) if detail else False,
                "synced_at": format_timestamp(detail.synced_at if detail else None),
                "user_detail_updated_at": format_timestamp(
                    detail.updated_at if detail else None
                ),
            }
        )

    excel_bytes = build_user_details_workbook(rows)

    timestamp_slug = datetime.now().strftime("%d-%m-%Y_%H%M%S")
    if user_id is not None and single_user_label:
        filename = f"{single_user_label}_user_details.xlsx"
    else:
        filename = f"users_details_export_{timestamp_slug}.xlsx"

    return excel_bytes, filename
