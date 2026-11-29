"""单据接口：上传图片 → 返回结构化单据字段。"""
from fastapi import APIRouter, File, HTTPException, UploadFile
from pydantic import BaseModel

from app.schemas.document import DocumentRecognizedOut
from app.services.ocr_service import OcrError, recognize_document

router = APIRouter(prefix="/api/v1", tags=["document"])

# 鉴权暂缓：与 tag.py 保持一致（该文件同样未挂鉴权），联调时统一加 get_current_user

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
