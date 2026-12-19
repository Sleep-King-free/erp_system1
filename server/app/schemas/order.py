"""客户订单查询结果。"""
from datetime import date
from decimal import Decimal

from pydantic import BaseModel


class OrderOut(BaseModel):
    id: int
    customer_id: int
    amount: Decimal
    order_date: date
    sales_id: int
    sales_name: str | None


class OrderPageOut(BaseModel):
    total: int
    page: int
    page_size: int
    items: list[OrderOut]
