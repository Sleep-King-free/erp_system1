"""单据相关 Pydantic 模型。

两层模型要分开看：

- `DocumentItemOut` / `DocumentRecognizedOut`：识别接口用，**数值一律字符串**，
  因为模型读出来的东西可能有空串、有多余字符，这一层原样承载、不做加工。
- `DocumentCreate` 及以后的：入账与查询用，数值由路由统一转 `Decimal` 再落库。
"""
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints


# ---------- 识别接口（不落库，数值用字符串原样承载） ----------


class DocumentItemOut(BaseModel):
    """单据明细行（识别结果，尚未入账，数值一律用字符串承载）。"""

    product_name: str = ""
    quantity: str = ""
    unit_price: str = ""
    amount: str = ""


class DocumentRecognizedOut(BaseModel):
    """识别接口的响应：模型从图片里读到的字段。

    这一层不做业务判断——读不到的字段返回空字符串，
    该不该收这张单、能不能入账，由后续的规则和人工复核决定。
    """

    document_type: str = ""
    document_date: str = ""
    partner_name: str = ""
    total_amount: str = ""
    items: list[DocumentItemOut] = Field(default_factory=list)


# ---------- 入账接口（落库，请求侧） ----------

# 空白仍表示未识别。非空值须符合数据库精度，在写入单头前拒绝整张错误单据。
MoneyText = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^(?:[0-9]{1,12}(?:\.[0-9]{1,2})?)?$")]
QuantityText = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^(?:[0-9]{1,9}(?:\.[0-9]{1,3})?)?$")]


class DocumentItemIn(BaseModel):
    """入账请求里的一行明细。

    `line_no` 可选：前端传了就用传的，没传按列表顺序从 1 自动编号。
    其余数值字段保持**字符串**类型——前端拿到的就是识别接口返回的字符串，
    让它在入账前统一转成数字，反而多一道出错的机会。
    """

    line_no: int | None = None
    product_name: str | None = None
    spec: str | None = None
    unit: str | None = None
    quantity: QuantityText | None = None
    unit_price: MoneyText | None = None
    amount: MoneyText | None = None
    remark: str | None = None


class DocumentCreate(BaseModel):
    """入账请求：一张单据 + 若干明细。

    `document_date` 用 `date` 类型接收，格式不对（比如 "2026-13-45"）
    会在校验阶段直接被 Pydantic 挡下并返回 422，不会带着脏数据进数据库。
    """

    document_type: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]
    document_no: str | None = Field(default=None, max_length=50)
    document_date: date | None = None
    partner_name: str | None = Field(default=None, max_length=100)
    total_amount: MoneyText | None = None
    status: Literal["PENDING", "CONFIRMED"] = "PENDING"
    source_image: str | None = None
    remark: str | None = None
    items: list[DocumentItemIn] = Field(default_factory=list)


# ---------- 查询接口（输出侧） ----------


class DocumentUpdate(BaseModel):
    """替换可编辑主表字段；不接受明细、创建人和创建时间。"""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    document_type: str = Field(min_length=1, max_length=20)
    document_no: str | None = Field(max_length=50)
    document_date: date | None
    partner_name: str = Field(min_length=1, max_length=100)
    total_amount: Decimal | None = Field(ge=0, max_digits=14, decimal_places=2, allow_inf_nan=False)
    status: Literal["PENDING", "CONFIRMED"]
    remark: str | None


class DocumentItemDetailOut(BaseModel):
    """详情里返回的明细行。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    line_no: int
    product_name: str | None = None
    spec: str | None = None
    unit: str | None = None
    quantity: Decimal | None = None
    unit_price: Decimal | None = None
    amount: Decimal | None = None
    remark: str | None = None
    is_valid: bool


class DocumentOut(BaseModel):
    """单据主表字段（列表与详情共用）。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    document_no: str | None = None
    document_type: str
    document_date: date | None = None
    partner_name: str | None = None
    total_amount: Decimal | None = None
    status: str
    source_image: str | None = None
    remark: str | None = None
    created_by: int | None = None
    created_at: datetime


class DocumentDetailOut(DocumentOut):
    """单据详情：主表字段 + 明细列表。"""

    items: list[DocumentItemDetailOut] = Field(default_factory=list)


class DocumentPageOut(BaseModel):
    """分页结果。

    `total` 是筛选后的总条数（不是本页条数），前端才能算出总页数。
    """

    total: int
    page: int
    page_size: int
    items: list[DocumentOut] = Field(default_factory=list)
