"""审核相关 Pydantic 模型。"""
from pydantic import BaseModel, ConfigDict


class AuditTaskOut(BaseModel):
    """审核任务响应模型。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    report_id: int
    status: str
    reviewer_id: int | None = None
    remark: str | None = None


class AuditConfirm(BaseModel):
    """审核确认请求体：通过(CONFIRMED)或驳回(REJECTED)。"""

    status: str
    remark: str | None = None
