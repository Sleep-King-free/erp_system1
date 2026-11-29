"""单据相关 Pydantic 模型。"""
from pydantic import BaseModel, Field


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
