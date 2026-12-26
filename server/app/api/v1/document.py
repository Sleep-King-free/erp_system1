"""单据接口：识别 → 入账 → 查询。"""
from decimal import Decimal, ROUND_HALF_UP
from hashlib import sha256
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

from app.api.v1.auth import get_current_admin
from app.db.session import get_db
from app.models import Document, DocumentItem
from app.schemas.document import (
    DocumentCreate,
    DocumentDetailOut,
    DocumentItemDetailOut,
    DocumentOut,
    DocumentPageOut,
    DocumentRecognizedOut,
    DocumentUpdate,
)
from app.services.ocr_service import OcrError, recognize_document

router = APIRouter(prefix="/api/v1", tags=["document"])

# 管理台读写单独校验管理员。旧版小程序接口的鉴权仍需团队统一接入。


# ---------- 工具函数 ----------


def _to_decimal(text: str | None, digits: str = "0.01") -> Decimal | None:
    """空串/None -> None，其余转 Decimal 并按位数四舍五入。

    两点必须守住：

    1. **空串转 None，不转 0。** 识别没读出来的数量就是「不知道」，
       记成 0 会让报表把它当成「确实为零」，语义完全不同。
    2. **不用 float。** 82125.00 经过二进制浮点会变成 82124.999999，
       金额、数量一律走 Decimal。
    """
    if text is None:
        return None
    text = text.strip()
    if not text:
        return None
    # DocumentCreate 已校验格式和精度；这里仅补齐小数位。
    return Decimal(text).quantize(Decimal(digits))


def _clean_text(text: str | None) -> str | None:
    """去首尾空白；空串一律归 None（数据库里不存 "")."""
    if text is None:
        return None
    text = text.strip()
    return text or None


# ---------- 识别（不落库） ----------

_ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp"}
_MAX_UPLOAD_BYTES = 8 * 1024 * 1024
_MIME_BY_SUFFIX = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}


def _resolve_mime(filename: str, content_type: str | None) -> str:
    """确定图片真实类型：优先看扩展名，其次看请求头声明。

    png 若声明成 jpeg，模型接口会拒掉，所以不能只信 content_type。
    """
    suffix = ("." + filename.rsplit(".", 1)[-1].lower()) if "." in filename else ""
    if suffix in _MIME_BY_SUFFIX:
        return _MIME_BY_SUFFIX[suffix]
    if content_type in _ALLOWED_MIME:
        return content_type
    return ""


@router.post(
    "/documents/recognize",
    response_model=DocumentRecognizedOut,
    summary="上传单据图片，返回识别结果（不落库）",
)
async def recognize(
    file: UploadFile = File(..., description="单据图片，支持 jpg / png / webp，不超过 8MB"),
):
    """识别单张单据图片，返回结构化的字段。

    本接口**不落库**：识别结果只回给前端回填，人工核对后再走入账接口。
    这就是「AI 不直接改数据」的落地方式——模型只负责看懂，人负责确认。
    """
    mime = _resolve_mime(file.filename or "", file.content_type)
    if not mime:
        raise HTTPException(status_code=400, detail="只支持 jpg / png / webp 格式的图片")

    image_bytes = await file.read()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="上传的文件是空的")
    if len(image_bytes) > _MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="图片超过 8MB，请压缩后再上传")

    try:
        result = recognize_document(image_bytes, mime)
    except OcrError as exc:
        # 模型侧的问题一律归为 502：不是调用方的错，也不是本服务的逻辑错
        raise HTTPException(status_code=502, detail=f"识别失败：{exc}") from exc

    return DocumentRecognizedOut(**result)


# ---------- 入账 ----------


@router.post(
    "/documents",
    response_model=DocumentDetailOut,
    status_code=201,
    summary="入账：保存一张单据及其明细",
)
def create_document(payload: DocumentCreate, db: Session = Depends(get_db)):
    """把人工核对过的单据写进数据库。

    **主表和明细必须在同一个事务里**：中间任何一步失败都不许留下
    「有单头、没明细」的半张单。所以这里用 `flush` 拿自增 id 但不提交，
    等所有明细都 `add` 完了才 `commit` 一次。
    """
    document_no = _clean_text(payload.document_no)
    if document_no and db.scalar(select(Document.id).where(Document.document_no == document_no)):
        raise HTTPException(status_code=409, detail=f"单据编号 {document_no} 已存在")

    document = Document(
        document_no=document_no,
        document_type=payload.document_type.strip(),
        document_date=payload.document_date,
        partner_name=_clean_text(payload.partner_name),
        total_amount=_to_decimal(payload.total_amount, "0.01"),
        status=payload.status,
        source_image=_clean_text(payload.source_image),
        remark=_clean_text(payload.remark),
    )
    db.add(document)
    # flush 只把 SQL 发出去、拿到自增主键，事务还没提交——此时失败可以整单回滚
    db.flush()

    for index, row in enumerate(payload.items, start=1):
        quantity = _to_decimal(row.quantity, "0.001")
        db.add(
            DocumentItem(
                document_id=document.id,
                line_no=row.line_no if row.line_no is not None else index,
                product_name=_clean_text(row.product_name),
                spec=_clean_text(row.spec),
                unit=_clean_text(row.unit),
                quantity=quantity,
                unit_price=_to_decimal(row.unit_price, "0.01"),
                amount=_to_decimal(row.amount, "0.01"),
                remark=_clean_text(row.remark),
                # 数量为空的行判为无效：没数量的明细对不了账，留着但标记出来
                is_valid=quantity is not None,
            )
        )

    db.commit()
    db.refresh(document)  # 取回 created_at 等库端默认值

    # 入账成功直接把完整单据（含明细）回给前端，省一次「保存后再查一遍」的往返
    detail = DocumentDetailOut.model_validate(document)
    detail.items = db.scalars(
        select(DocumentItem)
        .where(DocumentItem.document_id == document.id)
        .order_by(DocumentItem.line_no, DocumentItem.id)
    ).all()
    return detail


@router.put("/documents/{document_id}", response_model=DocumentDetailOut)
def update_document(document_id: int, payload: DocumentUpdate, db: Session = Depends(get_db)):
    """人工修改单据主表，保留原 ID、创建信息和所有明细。"""
    document = db.get(Document, document_id)
    if document is None:
        raise HTTPException(status_code=404, detail="单据不存在")
    _save_header(document, payload, db)
    return get_document(document_id, db)


def _save_header(document: Document, payload: DocumentUpdate, db: Session) -> None:
    values = payload.model_dump()
    values["document_no"] = _clean_text(payload.document_no)
    values["remark"] = _clean_text(payload.remark)
    if values["document_no"] and db.scalar(select(Document.id).where(
        Document.document_no == values["document_no"], Document.id != document.id
    )):
        raise HTTPException(status_code=409, detail="单据编号已存在，请换一个编号")
    for field, value in values.items():
        setattr(document, field, value)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="保存冲突，请刷新单据后重试") from exc
    db.refresh(document)


# ---------- 查询 ----------


@router.get("/documents", response_model=DocumentPageOut, summary="单据列表（分页 + 筛选）")
def list_documents(
    page: int = Query(1, ge=1, description="页码，从 1 开始"),
    page_size: int = Query(20, ge=1, le=100, description="每页条数，最多 100"),
    document_type: str | None = Query(None, description="按单据类型筛选，如「采购单」"),
    partner_name: str | None = Query(None, description="按往来单位模糊筛选"),
    status: str | None = Query(None, description="按状态筛选，PENDING / CONFIRMED"),
    db: Session = Depends(get_db),
):
    """分页返回单据主表列表（不含明细，明细走详情接口）。

    `total` 必须是**筛选后的总条数**，不能是 `len(items)`——
    前端要用它算总页数，给本页条数会算出一页。
    """
    conditions = []
    if document_type:
        conditions.append(Document.document_type == document_type)
    if partner_name:
        conditions.append(Document.partner_name.like(f"%{partner_name}%"))
    if status:
        conditions.append(Document.status == status)

    return _document_page(db, conditions, page, page_size)


def _document_page(db, conditions, page, page_size):
    total = db.scalar(select(func.count()).select_from(Document).where(*conditions)) or 0

    rows = db.scalars(
        select(Document)
        .where(*conditions)
        .order_by(Document.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()

    return DocumentPageOut(
        total=total,
        page=page,
        page_size=page_size,
        items=[DocumentOut.model_validate(row) for row in rows],
    )


# ---------- 以下为连通性测试接口，保留用于排查「接口有没有挂上」 ----------


class DocumentDemoOut(BaseModel):
    """返回给前端的单据结构（假数据，仅用于连通性测试）。"""

    document_type: str
    date: str
    partner: str
    total_amount: str
    items: list[dict]


@router.get("/documents/ping", response_model=DocumentDemoOut)
def ping_document():
    """连通性测试：确认单据接口已经挂上。"""
    return DocumentDemoOut(
        document_type="采购单",
        date="2026-11-22",
        partner="测试供应商",
        total_amount="82125",
        items=[
            {"品名": "货品A", "数量": "165", "单价": "105", "金额": "17325"},
        ],
    )


@router.get("/documents/ping/count")
def ping_count():
    """返回一个数字，最容易看出接口通没通。"""
    return {"count": 1, "message": "单据接口已挂载"}


# ---------- 详情：必须放最后，见函数内注释 ----------


@router.get(
    "/documents/{document_id}",
    response_model=DocumentDetailOut,
    summary="单据详情（含明细）",
)
def get_document(document_id: int, db: Session = Depends(get_db)):
    """按 id 取单据和它的全部明细。

    id 不存在返回 404，不是 500——`db.get` 取不到就返回 None，
    后面绝不能直接访问 `document.items`，那样会抛 AttributeError 变成 500。

    ⚠ 本函数**必须放在所有 `/documents/xxx` 静态路径之后**：
    FastAPI 按注册顺序匹配，`{document_id}` 排在前面会把 `/documents/ping`
    当成 id 吃掉，返回 422。踩过一次，别挪回去。
    """
    document = db.get(Document, document_id)
    if document is None:
        raise HTTPException(status_code=404, detail="单据不存在")

    items = db.scalars(
        select(DocumentItem)
        .where(DocumentItem.document_id == document_id)
        .order_by(DocumentItem.line_no, DocumentItem.id)
    ).all()

    detail = DocumentDetailOut.model_validate(document)
    detail.items = [DocumentItemDetailOut.model_validate(item) for item in items]
    return detail


# 管理后台台账。核对结果不自动写回原单。
@router.get(
    "/admin/documents", response_model=DocumentPageOut,
    response_model_exclude={"items": {"__all__": {"source_image"}}},
    dependencies=[Depends(get_current_admin)],
)
def admin_documents(
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=100),
    q: str = Query("", max_length=100),
    document_type: str | None = Query(None, max_length=20),
    status: Literal["PENDING", "CONFIRMED"] | None = None,
    db: Session = Depends(get_db),
):
    conditions = []
    if keyword := q.strip():
        conditions.append(or_(
            Document.document_no.icontains(keyword, autoescape=True),
            Document.partner_name.icontains(keyword, autoescape=True),
        ))
    if document_type:
        conditions.append(Document.document_type == document_type)
    if status:
        conditions.append(Document.status == status)
    return _document_page(db, conditions, page, page_size)


class DocumentReview(DocumentDetailOut):
    revision: str
    line_notes: dict[int, str]
    item_total: Decimal | None
    difference: Decimal | None


@router.get(
    "/admin/documents/{document_id}", response_model=DocumentReview,
    response_model_exclude={"source_image"}, dependencies=[Depends(get_current_admin)],
)
def admin_document_detail(document_id: int, db: Session = Depends(get_db)):
    detail = get_document(document_id, db)
    notes = {}
    total = Decimal("0.00")
    complete = bool(detail.items)
    for line in detail.items:
        if not line.is_valid or line.quantity is None:
            notes[line.id] = "缺少数量" if line.quantity is None else "无效行"
            complete = False
            continue
        if line.amount is None:
            notes[line.id] = "缺少金额"
            complete = False
            continue
        total += line.amount
        if line.unit_price is None:
            notes[line.id] = "缺少单价"
        else:
            expected = (line.quantity * line.unit_price).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            if expected != line.amount:
                notes[line.id] = f"数量 × 单价为 {expected}，请核对折扣或录入值"
    return DocumentReview(
        **detail.model_dump(), revision=_revision(detail), line_notes=notes, item_total=total if complete else None,
        difference=detail.total_amount - total if complete and detail.total_amount is not None else None,
    )


def _revision(document: Document | DocumentDetailOut) -> str:
    header = DocumentOut.model_validate(document, from_attributes=True)
    fields = set(DocumentUpdate.model_fields) | {"id"}
    return sha256(header.model_dump_json(include=fields).encode()).hexdigest()


@router.put(
    "/admin/documents/{document_id}", response_model=DocumentReview,
    response_model_exclude={"source_image"}, dependencies=[Depends(get_current_admin)],
)
def admin_update_document(
    document_id: int, revision: str, payload: DocumentUpdate, db: Session = Depends(get_db),
):
    """锁定主表并核对打开编辑器时的版本，沿用小程序的主表校验与保存逻辑。"""
    document = db.scalar(select(Document).where(Document.id == document_id)
                         .with_for_update().execution_options(populate_existing=True))
    if document is None:
        raise HTTPException(status_code=404, detail="单据不存在")
    if revision != _revision(document):
        raise HTTPException(status_code=412, detail="单据已变化，请重新核对")
    _save_header(document, payload, db)
    return admin_document_detail(document_id, db)
