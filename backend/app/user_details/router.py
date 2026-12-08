import io
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from app.database.db import get_db
from app.user_details.schemas import UserDetailsSchema, AssignEmergencyRelationPayload
from app.user_details import service
from app.user_details.export_service import generate_users_excel
from app.utils.status_codes import StatusCode, ResponseMessage, api_response
from app.utils.dependencies import authenticate_user, require_roles

router = APIRouter(
    prefix="/user-details",
    tags=["User Details"],
    dependencies=[Depends(authenticate_user)],
)


@router.post("/save-user-details")
async def add_user_details(
    data: UserDetailsSchema,
    user_id: int = Depends(authenticate_user),
    request: Request = None,
):
    """
    Add user recruitment details.
    If details already exist, they will be overwritten (updated).
    """
    # Only run duplicate check if the user is a regular candidate (not admin/project_lead)
    run_check = True
    user_role = getattr(request.state, "user_role", None) if request else None
    if user_role in ["admin", "project_lead"]:
        run_check = False

    target_user_id = (
        data.user_id
        if (data.user_id and user_role in ["admin", "project_lead"])
        else user_id
    )

    result = await service.save_user_details(
        target_user_id, data, run_duplicate_check=run_check
    )
    return api_response(
        StatusCode.CREATED, ResponseMessage.CREATED("User detail"), data=result
    )


@router.put("/edit-user-details")
async def update_user_details(
    data: UserDetailsSchema,
    user_id: int = Depends(authenticate_user),
    request: Request = None,
):
    """
    Update existing user recruitment details.
    """
    user_role = getattr(request.state, "user_role", None) if request else None
    target_user_id = (
        data.user_id
        if (data.user_id and user_role in ["admin", "project_lead"])
        else user_id
    )

    # Always disable duplicate check for updates/edits
    result = await service.save_user_details(
        target_user_id, data, run_duplicate_check=False
    )
    return api_response(
        StatusCode.OK, ResponseMessage.UPDATED("User detail"), data=result
    )


@router.get("/get-user-details/{id}")
def get_user_details_by_id(id: int):
    """
    Get user details by ID.
    """
    result = service.get_user_details(id)
    return api_response(
        StatusCode.OK, ResponseMessage.FETCHED("User detail"), data=result
    )


@router.post("/assign-emergency-relation")
async def assign_emergency_relation(payload: AssignEmergencyRelationPayload):
    """
    Assign a custom emergency relation code to a specific user.
    """
    result = await service.assign_emergency_relation(
        payload.user_id, payload.relation_code
    )
    return api_response(
        StatusCode.OK, ResponseMessage.UPDATED("User detail"), data=result
    )


@router.get(
    "/export-excel",
    dependencies=[Depends(require_roles(["admin"]))],
)
async def export_user_details_excel(
    user_id: int | None = Query(default=None),
    search: str | None = Query(default=None),
    department_id: int | None = Query(default=None),
    test_level_id: int | None = Query(default=None),
    status: str | None = Query(default=None),
    date_from: str | None = Query(default=None),
    date_to: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    """Export users (role='user') + user_details as a styled .xlsx Excel file."""
    try:
        excel_bytes, filename = generate_users_excel(
            db=db,
            user_id=user_id,
            search=search,
            department_id=department_id,
            test_level_id=test_level_id,
            status=status,
            date_from=date_from,
            date_to=date_to,
        )
        return StreamingResponse(
            io.BytesIO(excel_bytes),
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={
                "Content-Disposition": f'attachment; filename="{filename}"',
                "Access-Control-Expose-Headers": "Content-Disposition",
            },
        )
    except Exception as exc:
        raise HTTPException(
            status_code=StatusCode.INTERNAL_SERVER_ERROR,
            detail=f"Excel export failed: {str(exc)}",
        )
