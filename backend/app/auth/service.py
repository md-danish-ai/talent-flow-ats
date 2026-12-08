# app/auth/service.py

from app.database.db import SessionLocal
from app.auth.utils import hash_password, verify_password, generate_jwt
from fastapi import HTTPException
from app.utils.status_codes import StatusCode
from app.users.models import User
from app.interview_attempts.models import InterviewRecord
from app.user_details.models import UserDetail
from app.sync.models import UserSyncLog
from app.paper_assignments.repository import assign_best_paper
from datetime import date as dt_date, datetime, time
from sqlalchemy import func, or_
from sqlalchemy.orm.attributes import flag_modified
from sqlalchemy.orm import aliased
from app.utils.enums import ProcessStatus, RoleType, InterviewStatus
from app.paper_assignments.models import PaperAssignment
from app.papers.models import Paper
from app.departments.models import Department
from app.classifications.models import Classification as Cls
from app.utils.pagination import create_paginated_response, PaginationParams
from app.utils.expiration import run_auto_expiration
from app.utils.department_helpers import (
    requires_interview_department,
    exclude_no_interview_users,
)


def signup_user(data):
    db_session = SessionLocal()
    try:
        # Check if department requires interview process
        needs_interview = requires_interview_department(db_session, data.department_id)
        if needs_interview and not data.test_level_id:
            raise HTTPException(
                status_code=StatusCode.BAD_REQUEST,
                detail="Exam level is required for this department.",
            )

        existing_user = (
            db_session.query(User).filter(User.mobile == data.mobile).first()
        )
        if existing_user:
            raise HTTPException(
                status_code=StatusCode.CONFLICT,
                detail="This mobile number is already registered.",
            )

        hashed_password = hash_password(data.mobile)

        new_user = User(
            username=data.name,
            mobile=data.mobile,
            email=data.email,
            password=hashed_password,
            test_level_id=data.test_level_id,
            department_id=data.department_id,
            role="user",
            is_active=True,
            created_by=None,
        )
        db_session.add(new_user)
        db_session.commit()
        db_session.refresh(new_user)

        # Trigger Auto-Assignment immediately after signup
        try:
            if needs_interview:
                assign_best_paper(
                    db=db_session,
                    user_id=new_user.id,
                    department_id=new_user.department_id,
                    test_level_id=new_user.test_level_id,
                    assigned_date=dt_date.today(),
                )
            if new_user.department_id and new_user.test_level_id:
                new_user.process_status = ProcessStatus.READY.value
            db_session.commit()
        except Exception as e:
            # Log error but don't fail signup.
            print(f"Auto-assignment failed for user {new_user.id}: {str(e)}")

        user_data = {
            "id": new_user.id,
            "username": new_user.username,
            "role": new_user.role,
            "department_id": new_user.department_id,
            "requires_interview": needs_interview,
        }
        token = generate_jwt(user_data)
        return {"access_token": token, "user": user_data}

    except HTTPException:
        raise
    except Exception:
        db_session.rollback()
        raise HTTPException(
            status_code=StatusCode.INTERNAL_SERVER_ERROR,
            detail="An internal server error occurred. Please try again later.",
        )
    finally:
        db_session.close()


def signin_user(data):
    db_session = SessionLocal()
    try:
        if not data.mobile and not data.email:
            raise HTTPException(
                status_code=StatusCode.BAD_REQUEST,
                detail="Please provide either an email or a mobile number to sign in.",
            )

        user = None
        # 1. Primary Lookups
        if data.mobile:
            user = db_session.query(User).filter(User.mobile == data.mobile).first()
            if not user:
                raise HTTPException(
                    status_code=StatusCode.UNAUTHORIZED,
                    detail="The mobile number provided is not registered.",
                )
        elif data.email:
            user = db_session.query(User).filter(User.email == data.email).first()
            if not user:
                raise HTTPException(
                    status_code=StatusCode.UNAUTHORIZED,
                    detail="The email address provided is not registered.",
                )

        # 2. Cross-check for Admins (if both provided)
        if data.mobile and data.email:
            if user.email != data.email:
                raise HTTPException(
                    status_code=StatusCode.UNAUTHORIZED,
                    detail="The provided email and mobile number do not match.",
                )

        # 3. Auto-expiration Check (Before checking if active)
        if user.role == RoleType.USER.value:
            run_auto_expiration(db_session)
            db_session.refresh(user)

        if not user.is_active:
            raise HTTPException(
                status_code=StatusCode.FORBIDDEN,
                detail="Your account is currently inactive. Please contact the administrator.",
            )

        # 4. Password Check
        if not verify_password(data.password, user.password):
            raise HTTPException(
                status_code=StatusCode.UNAUTHORIZED,
                detail="The password you entered is incorrect.",
            )

        # Role is now auto-detected from the database record

        # For regular users, check/trigger auto-assignment on login if not already assigned
        if user.role == RoleType.USER.value:
            try:
                if requires_interview_department(db_session, user.department_id):
                    assign_best_paper(
                        db=db_session,
                        user_id=user.id,
                        department_id=user.department_id,
                        test_level_id=user.test_level_id,
                        assigned_date=dt_date.today(),
                    )
                user.process_status = ProcessStatus.READY.value
                db_session.commit()
            except Exception as e:
                print(
                    f"Auto-assignment during login failed for user {user.id}: {str(e)}"
                )

        user_data = {
            "id": user.id,
            "username": user.username,
            "role": user.role,
            "department_id": user.department_id,
            "requires_interview": requires_interview_department(
                db_session, user.department_id
            ),
        }
        token = generate_jwt(user_data)
        return {
            "access_token": token,
            "user": user_data,
        }

    finally:
        db_session.close()


def _create_staff(data, role):
    db_session = SessionLocal()
    try:
        existing_user = (
            db_session.query(User).filter(User.mobile == data.mobile).first()
        )
        if existing_user:
            raise HTTPException(
                status_code=StatusCode.CONFLICT,
                detail="This mobile number is already registered.",
            )

        hashed_password = hash_password(data.mobile)

        new_user = User(
            username=data.name,
            mobile=data.mobile,
            email=data.email,
            password=hashed_password,
            role=role,
            is_active=True,
            created_by=None,
        )
        db_session.add(new_user)
        db_session.commit()
        db_session.refresh(new_user)

        user_data = {
            "id": new_user.id,
            "username": new_user.username,
            "role": new_user.role,
        }
        token = generate_jwt(user_data)
        return {"access_token": token, "user": user_data}

    except HTTPException:
        raise
    except Exception:
        db_session.rollback()
        raise HTTPException(
            status_code=StatusCode.INTERNAL_SERVER_ERROR,
            detail="An internal server error occurred. Please try again later.",
        )
    finally:
        db_session.close()


def create_admin(data):
    return _create_staff(data, "admin")


def create_project_lead(data):
    return _create_staff(data, "project_lead")


def get_user_by_id(user_id):
    db_session = SessionLocal()
    try:
        user_obj = db_session.query(User).filter(User.id == user_id).first()

        if not user_obj:
            return None

        if not user_obj.is_active:
            raise HTTPException(
                status_code=StatusCode.UNAUTHORIZED,
                detail="Your account is currently inactive. Please contact the administrator.",
            )

        user = {
            "id": user_obj.id,
            "username": user_obj.username,
            "mobile": user_obj.mobile,
            "email": user_obj.email,
            "role": user_obj.role,
            "is_active": user_obj.is_active,
            "test_level_id": user_obj.test_level_id,
            "test_level_name": user_obj.test_level.name
            if user_obj.test_level
            else None,
            "department_id": user_obj.department_id,
            "department_name": user_obj.department.name
            if user_obj.department
            else None,
            "requires_interview": requires_interview_department(
                db_session, user_obj.department_id
            ),
            "created_at": user_obj.created_at,
        }

        if user["role"] == RoleType.USER.value:
            details = (
                db_session.query(UserDetail)
                .filter(UserDetail.user_id == user_id)
                .first()
            )
            if details:
                user["is_submitted"] = details.is_submitted
                user["is_interview_submitted"] = details.is_interview_submitted

                # Fetch relation mapping to dynamically populate relation labels if empty
                relations = (
                    db_session.query(Cls).filter(Cls.type == "family_relation").all()
                )
                relation_map = {r.code: r.name for r in relations}

                family_details_copy = []
                if details.family_details:
                    for member in details.family_details:
                        member_copy = dict(member)
                        if not member_copy.get("relationLabel"):
                            relation_code = member_copy.get("relation")
                            member_copy["relationLabel"] = relation_map.get(
                                relation_code, relation_code
                            )
                        family_details_copy.append(member_copy)
                else:
                    family_details_copy = details.family_details

                # Auto-detect if candidate has attempted an interview test previously
                has_past_attempt = (
                    db_session.query(InterviewRecord)
                    .filter(InterviewRecord.user_id == user_id)
                    .first()
                    is not None
                )

                soi = (
                    dict(details.source_of_information)
                    if details.source_of_information
                    else {}
                )
                if "interviewedBefore" not in soi or soi["interviewedBefore"] is None:
                    soi["interviewedBefore"] = has_past_attempt
                elif has_past_attempt:
                    soi["interviewedBefore"] = True

                if "workedBefore" not in soi or soi["workedBefore"] is None:
                    soi["workedBefore"] = False

                user["recruitment_details"] = {
                    "personalDetails": details.personal_details,
                    "familyDetails": family_details_copy,
                    "sourceOfInformation": soi,
                    "educationDetails": details.education_details,
                    "workExperienceDetails": details.work_experience_details,
                    "otherDetails": details.other_details,
                }
            else:
                user["is_submitted"] = False
                user["is_interview_submitted"] = False
                user["recruitment_details"] = None
        else:
            user["is_submitted"] = False
            user["is_interview_submitted"] = False
            user["recruitment_details"] = None

        return user
    finally:
        db_session.close()


def get_users_by_role(
    role: str,
    page: int = 1,
    limit: int = 10,
    search: str = None,
    date_from: str = None,
    date_to: str = None,
    department_id: int = None,
    test_level_id: int = None,
    status: str = None,
    exclude_software: bool = False,
    is_synced: bool = None,
):
    db_session = SessionLocal()
    try:

        def safe_parse_date(value: str):
            """Parse a date string safely, returning None for invalid/partial dates."""
            if not value or not isinstance(value, str):
                return None
            try:
                # Basic cleanup
                v = value.strip().split(" ")[0]
                if "-" not in v:
                    return None
                parts = v.split("-")
                if len(parts) != 3:
                    return None
                # Year, Month, Day
                y, m, d = int(parts[0]), int(parts[1]), int(parts[2])
                return dt_date(y, m, d)
            except (ValueError, TypeError, IndexError):
                return None

        # 1. AUTO-EXPIRATION LOGIC (Bulk update for expired tests)
        run_auto_expiration(db_session)

        # 2. DATA RETRIEVAL
        range_from = safe_parse_date(date_from)
        range_to = safe_parse_date(date_to)

        # Pre-fetch all departments to avoid N+1 queries in response loop
        dept_requires_interview: dict[int, bool] = {
            dept.id: bool(dept.requires_interview)
            for dept in db_session.query(Department).all()
        }

        UserDept = aliased(Department)

        # Latest assignment per user via row_number()
        asgn_query = db_session.query(
            PaperAssignment.user_id,
            PaperAssignment.paper_id,
            PaperAssignment.department_id,
            PaperAssignment.test_level_id,
            PaperAssignment.is_attempted,
            PaperAssignment.assigned_date,
            func.row_number()
            .over(
                partition_by=PaperAssignment.user_id,
                order_by=PaperAssignment.id.desc(),
            )
            .label("rn"),
        )
        if range_from:
            end_date_filter = range_to if range_to else range_from
            asgn_query = asgn_query.filter(
                PaperAssignment.assigned_date.between(range_from, end_date_filter)
            )

        assignment_subq = asgn_query.subquery()

        # Latest attempt per user via row_number()
        attempt_subq = db_session.query(
            InterviewRecord.user_id,
            InterviewRecord.id,
            InterviewRecord.status,
            InterviewRecord.started_at,
            InterviewRecord.submitted_at,
            func.row_number()
            .over(
                partition_by=InterviewRecord.user_id,
                order_by=InterviewRecord.id.desc(),
            )
            .label("rn"),
        ).subquery()

        # Latest sync log per user via row_number()
        sync_log_subq = db_session.query(
            UserSyncLog.user_id,
            UserSyncLog.error_message,
            func.row_number()
            .over(
                partition_by=UserSyncLog.user_id,
                order_by=UserSyncLog.synced_at.desc(),
            )
            .label("rn"),
        ).subquery()

        results_query = (
            db_session.query(
                User,
                assignment_subq.c.paper_id.label("asgn_paper_id"),
                assignment_subq.c.department_id.label("asgn_dept_id"),
                assignment_subq.c.test_level_id.label("asgn_level_id"),
                assignment_subq.c.is_attempted.label("asgn_is_attempted"),
                assignment_subq.c.assigned_date.label("asgn_date"),
                Paper.paper_name,
                Department.name.label("asgn_dept_name"),
                Cls.name.label("level_name"),
                UserDept.name.label("user_dept_name"),
                attempt_subq.c.id.label("attempt_id"),
                attempt_subq.c.status.label("attempt_status"),
                attempt_subq.c.started_at.label("attempt_started_at"),
                attempt_subq.c.submitted_at.label("attempt_submitted_at"),
                UserDetail.is_submitted,
                UserDetail.is_interview_submitted,
                UserDetail.is_reinterview,
                UserDetail.reinterview_date,
                UserDetail.is_synced,
                UserDetail.synced_at,
                sync_log_subq.c.error_message.label("last_sync_error"),
            )
            .outerjoin(
                assignment_subq,
                (User.id == assignment_subq.c.user_id) & (assignment_subq.c.rn == 1),
            )
            .outerjoin(Paper, assignment_subq.c.paper_id == Paper.id)
            .outerjoin(Department, assignment_subq.c.department_id == Department.id)
            .outerjoin(UserDept, User.department_id == UserDept.id)
            .outerjoin(Cls, assignment_subq.c.test_level_id == Cls.id)
            .outerjoin(
                attempt_subq,
                (User.id == attempt_subq.c.user_id) & (attempt_subq.c.rn == 1),
            )
            .outerjoin(
                sync_log_subq,
                (User.id == sync_log_subq.c.user_id) & (sync_log_subq.c.rn == 1),
            )
            .outerjoin(UserDetail, User.id == UserDetail.user_id)
            .filter(User.role == role)
        )

        # Exclude Software department users if requested
        if exclude_software:
            results_query = exclude_no_interview_users(db_session, results_query)

        # Apply Filters
        if department_id:
            results_query = results_query.filter(
                or_(
                    User.department_id == department_id,
                    assignment_subq.c.department_id == department_id,
                )
            )
        if test_level_id:
            results_query = results_query.filter(
                assignment_subq.c.test_level_id == test_level_id
            )
        if search:
            pattern = f"%{search}%"
            results_query = results_query.filter(
                or_(
                    User.username.ilike(pattern),
                    User.email.ilike(pattern),
                    User.mobile.ilike(pattern),
                )
            )
        if is_synced is True:
            results_query = results_query.filter(UserDetail.is_synced.is_(True))
        elif is_synced is False:
            results_query = results_query.filter(
                or_(UserDetail.is_synced.is_(False), UserDetail.id.is_(None))
            )

        # 3. DATE FILTERS (Strictly New Registrations or Re-interviews)
        if range_from:
            start_date_obj = range_from
            end_date_obj = range_to if range_to else range_from

            # For TIMESTAMP (created_at) - explicitly cover the full day
            start_ts = datetime.combine(start_date_obj, time.min)
            end_ts = datetime.combine(end_date_obj, time.max)

            results_query = results_query.filter(
                or_(
                    User.created_at.between(start_ts, end_ts),
                    UserDetail.reinterview_date.between(start_date_obj, end_date_obj),
                )
            )

        # 4. STATUS FILTER
        if status and status != "all":
            if status == "pending":
                results_query = results_query.filter(
                    or_(
                        User.process_status == ProcessStatus.PENDING.value,
                        assignment_subq.c.rn.is_(None),
                    )
                )
            else:
                results_query = results_query.filter(User.process_status == status)

        total_records = results_query.count()
        results = (
            results_query.order_by(User.id.desc())
            .offset((page - 1) * limit)
            .limit(limit)
            .all()
        )

        data = [
            {
                "id": row.User.id,
                "username": row.User.username,
                "mobile": row.User.mobile,
                "email": row.User.email,
                "role": row.User.role,
                "created_at": row.User.created_at.isoformat()
                if row.User.created_at
                else None,
                "process_status": (
                    ProcessStatus.INPROGRESS.value
                    if (
                        row.attempt_id is not None
                        and row.attempt_status == InterviewStatus.STARTED.value
                        and not row.is_interview_submitted
                    )
                    else row.User.process_status
                ),
                "test_level_id": row.User.test_level_id,
                "test_level_name": row.User.test_level.name
                if row.User.test_level
                else None,
                "department_id": row.User.department_id,
                "department_name": row.user_dept_name,
                "is_active": row.User.is_active,
                "requires_interview": dept_requires_interview.get(
                    row.User.department_id, False
                ),
                "is_details_submitted": row.is_submitted
                if row.is_submitted is not None
                else False,
                "is_interview_submitted": row.is_interview_submitted
                if row.is_interview_submitted is not None
                else False,
                "is_reinterview": row.is_reinterview
                if row.is_reinterview is not None
                else False,
                "reinterview_date": row.reinterview_date.isoformat()
                if row.reinterview_date
                else None,
                "is_synced": bool(row.is_synced)
                if row.is_synced is not None
                else False,
                "synced_at": row.synced_at.isoformat() if row.synced_at else None,
                "last_sync_error": row.last_sync_error
                if hasattr(row, "last_sync_error")
                else None,
                "user_type": "returning"
                if (
                    row.is_reinterview
                    and row.reinterview_date
                    and range_from
                    and row.reinterview_date == range_from
                )
                else "new",
                "assignment": {
                    "is_assigned": row.asgn_paper_id is not None,
                    "paper_id": row.asgn_paper_id,
                    "paper_name": row.paper_name,
                    "department_id": row.asgn_dept_id,
                    "department_name": row.asgn_dept_name,
                    "test_level_id": row.asgn_level_id,
                    "test_level_name": row.level_name,
                    "assigned_date": row.asgn_date.isoformat()
                    if row.asgn_date
                    else None,
                    "is_attempted": bool(row.asgn_is_attempted)
                    or row.attempt_status
                    in [
                        InterviewStatus.SUBMITTED.value,
                        InterviewStatus.AUTO_SUBMITTED.value,
                    ],
                    "has_started": row.attempt_id is not None
                    and row.attempt_status == InterviewStatus.STARTED.value,
                }
                if row.asgn_paper_id
                else None,
            }
            for row in results
        ]

        return create_paginated_response(
            data=data,
            total_records=total_records,
            params=PaginationParams(page=page, limit=limit),
        )

    except Exception as e:
        print(f"Error in get_users_by_role: {str(e)}")
        raise HTTPException(
            status_code=StatusCode.INTERNAL_SERVER_ERROR,
            detail=f"Internal server error: {str(e)}",
        )
    finally:
        db_session.close()


def toggle_user_status(user_id: int, is_active: bool = None):
    db_session = SessionLocal()
    try:
        user = db_session.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(
                status_code=StatusCode.NOT_FOUND,
                detail="User not found.",
            )

        # If is_active is explicitly provided, use it. Otherwise toggle.
        if is_active is not None:
            user.is_active = is_active
        else:
            user.is_active = not user.is_active

        user.updated_at = datetime.now()

        db_session.commit()
        return {"id": user.id, "is_active": user.is_active}
    except HTTPException:
        raise
    except Exception:
        db_session.rollback()
        raise HTTPException(
            status_code=StatusCode.INTERNAL_SERVER_ERROR,
            detail="An internal server error occurred.",
        )
    finally:
        db_session.close()


def update_user_basic_info(user_id: int, data):
    db_session = SessionLocal()
    try:
        user = db_session.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(
                status_code=StatusCode.NOT_FOUND,
                detail="User not found.",
            )

        if data.name is not None:
            user.username = data.name
        if data.mobile is not None:
            # Check for conflict if mobile is changing
            if data.mobile != user.mobile:
                conflicting_user = (
                    db_session.query(User).filter(User.mobile == data.mobile).first()
                )
                if conflicting_user:
                    raise HTTPException(
                        status_code=StatusCode.CONFLICT,
                        detail="This mobile number is already registered.",
                    )
                user.mobile = data.mobile

                # Also update the user's password to match the new mobile number
                user.password = hash_password(data.mobile)
                # Also update UserDetail primaryMobile if it exists
                user_detail = (
                    db_session.query(UserDetail)
                    .filter(UserDetail.user_id == user_id)
                    .first()
                )
                if user_detail:
                    if user_detail.personal_details:
                        pd = dict(user_detail.personal_details)
                        pd["primaryMobile"] = data.mobile
                        user_detail.personal_details = pd
                    else:
                        user_detail.personal_details = {"primaryMobile": data.mobile}
                    flag_modified(user_detail, "personal_details")
        if data.email is not None:
            if data.email != user.email:
                user.email = data.email

                # Also update UserDetail email if it exists
                user_detail = (
                    db_session.query(UserDetail)
                    .filter(UserDetail.user_id == user_id)
                    .first()
                )
                if user_detail:
                    if user_detail.personal_details:
                        pd = dict(user_detail.personal_details)
                        pd["email"] = data.email
                        user_detail.personal_details = pd
                    else:
                        user_detail.personal_details = {"email": data.email}
                    flag_modified(user_detail, "personal_details")
        if data.test_level_id is not None:
            user.test_level_id = data.test_level_id
        if data.department_id is not None:
            user.department_id = data.department_id

        db_session.commit()
        db_session.refresh(user)
        return {"message": "User basic info updated successfully", "user_id": user.id}
    except HTTPException:
        raise
    except Exception as e:
        db_session.rollback()
        raise HTTPException(
            status_code=StatusCode.INTERNAL_SERVER_ERROR,
            detail=str(e),
        )
    finally:
        db_session.close()


def change_password(user_id: int, data):
    db_session = SessionLocal()
    try:
        user = db_session.query(User).filter(User.id == user_id).first()
        if not user:
            raise HTTPException(
                status_code=StatusCode.NOT_FOUND,
                detail="User not found.",
            )

        if not verify_password(data.current_password, user.password):
            raise HTTPException(
                status_code=StatusCode.BAD_REQUEST,
                detail="Incorrect current password.",
            )

        user.password = hash_password(data.new_password)
        db_session.commit()
        return {"message": "Password updated successfully"}
    except HTTPException:
        raise
    except Exception as e:
        db_session.rollback()
        raise HTTPException(
            status_code=StatusCode.INTERNAL_SERVER_ERROR,
            detail=f"An error occurred: {str(e)}",
        )
    finally:
        db_session.close()
