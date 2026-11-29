"""人工审核接口。"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.auth import get_current_admin
from app.db.session import get_db
from app.models import AuditTask, User
from app.schemas.audit import AuditConfirm, AuditTaskOut

router = APIRouter(prefix="/api/v1", tags=["audit"])


@router.get("/audit/tasks", response_model=list[AuditTaskOut])
def list_audit_tasks(
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    """待审核任务列表（仅 ADMIN）。"""
    return db.scalars(
        select(AuditTask).where(AuditTask.status == "PENDING").order_by(AuditTask.id)
    ).all()


@router.post("/audit/tasks/{task_id}/confirm", response_model=AuditTaskOut)
def confirm_audit_task(
    task_id: int,
    payload: AuditConfirm,
    admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    """管理员确认通过或驳回：status 传 CONFIRMED / REJECTED。"""
    if payload.status not in ("CONFIRMED", "REJECTED"):
        raise HTTPException(status_code=422, detail="status 只能为 CONFIRMED 或 REJECTED")
    task = db.get(AuditTask, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="审核任务不存在")
    if task.status != "PENDING":
        raise HTTPException(status_code=400, detail="该任务已处理")
    task.status = payload.status
    task.reviewer_id = admin.id
    task.remark = payload.remark
    db.commit()
    db.refresh(task)
    return task
