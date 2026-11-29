"""分析报告接口。"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1.auth import get_current_user
from app.db.session import get_db
from app.models import (
    AnalysisField,
    AnalysisReport,
    AuditTask,
    ChatRecord,
    Customer,
    CustomerTag,
    TagRule,
    User,
)
from app.schemas.report import AnalysisReportResponse
from app.services.ai_service import generate_analysis_report

router = APIRouter(prefix="/api/v1", tags=["report"])

CREDIBILITY_THRESHOLD = 80  # 整体可信度阈值：低于此值进入人工审核


def _mock_result() -> dict:
    """AI 异常时的降级兜底结果，保证演示流程不中断。"""
    return {
        "summary": "（降级）AI 暂不可用，已按规则生成占位分析，待人工复核。",
        "personality_type": "老虎型",
        "personality_analysis": "（降级）该客户偏支配型，决策快、重结果。",
        "companion_advice": "（降级）沟通直接说结果，少铺垫。",
        "action_suggestions": "（降级）本周内安排一次产品演示，并给出明确报价。",
    }


@router.post(
    "/reports/analyze/{customer_id}",
    response_model=AnalysisReportResponse,
    status_code=201,
)
def analyze_customer(
    customer_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """触发 AI 分析：读取聊天记录、生成报告、字段级可信度落库、自动打标、阈值分流。"""
    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=404, detail="客户不存在")
    # 数据隔离：SALES 只能分析本人名下客户
    if user.role != "ADMIN" and customer.owner_id != user.id:
        raise HTTPException(status_code=403, detail="无权分析该客户")

    # 拼接该客户的聊天记录作为分析输入
    chats = db.scalars(
        select(ChatRecord)
        .where(ChatRecord.customer_id == customer_id)
        .order_by(ChatRecord.id)
    ).all()
    if not chats:
        raise HTTPException(status_code=400, detail="该客户暂无聊天记录，无法分析")

    chat_text = "\n".join(c.content for c in chats)

    # 调用 AI 分析；异常则降级兜底，保证演示不中断
    try:
        raw = generate_analysis_report(chat_text)
        result = {
            "summary": raw.get("summary"),
            "personality_type": raw.get("personality_type"),
            "personality_analysis": raw.get("personality_analysis"),
            "companion_advice": raw.get("companion_advice"),
            "action_suggestions": raw.get("action_suggestions"),
        }
        fields = raw.get("fields") or []
    except Exception:  # noqa: BLE001 - AI 异常走兜底
        result = _mock_result()
        fields = []

    # 版本号递增：取该客户已有报告的最大版本 +1
    max_version = db.scalar(
        select(func.max(AnalysisReport.version)).where(
            AnalysisReport.customer_id == customer_id
        )
    )
    next_version = (max_version or 0) + 1

    report = AnalysisReport(
        customer_id=customer_id,
        version=next_version,
        created_by=user.id,
        **result,
    )
    db.add(report)
    db.flush()  # 拿到 report.id

    # 1) 字段级可信度与原文依据落库
    for f in fields:
        if not isinstance(f, dict):
            continue
        db.add(
            AnalysisField(
                report_id=report.id,
                field_key=f.get("field_key"),
                value=f.get("value"),
                credibility=f.get("credibility"),
                source_text=f.get("source_text"),
            )
        )

    # 2) 自动打标：命中 tag_rule 关键字则给客户打上对应标签（去重）
    rules = db.scalars(select(TagRule)).all()
    for rule in rules:
        if rule.keyword and rule.keyword in chat_text:
            exists = db.scalar(
                select(CustomerTag).where(
                    CustomerTag.customer_id == customer_id,
                    CustomerTag.tag_id == rule.tag_id,
                )
            )
            if exists is None:
                db.add(CustomerTag(customer_id=customer_id, tag_id=rule.tag_id))

    # 3) 阈值分流：整体可信度低于阈值则生成待审核任务
    credibilities = [
        f.get("credibility")
        for f in fields
        if isinstance(f, dict) and isinstance(f.get("credibility"), (int, float))
    ]
    overall = sum(credibilities) / len(credibilities) if credibilities else 50.0
    if overall < CREDIBILITY_THRESHOLD:
        db.add(AuditTask(report_id=report.id, status="PENDING"))

    db.commit()
    db.refresh(report)
    return report
