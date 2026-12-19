"""按客户查询订单；归属校验先于订单查询。"""
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1.auth import get_current_user
from app.db.session import get_db
from app.models import Customer, Order, User
from app.schemas.order import OrderOut, OrderPageOut

router = APIRouter(prefix="/api/v1", tags=["order"])


@router.get("/customers/{customer_id}/orders", response_model=OrderPageOut)
def list_customer_orders(
    customer_id: int,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=404, detail="客户不存在")
    if user.role != "ADMIN" and customer.owner_id != user.id:
        raise HTTPException(status_code=403, detail="无权访问该客户的订单")

    condition = Order.customer_id == customer_id
    total = db.scalar(select(func.count()).select_from(Order).where(condition)) or 0
    rows = db.execute(
        select(Order, User.username)
        .outerjoin(User, Order.sales_id == User.id)
        .where(condition)
        .order_by(Order.order_date.desc(), Order.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return OrderPageOut(
        total=total, page=page, page_size=page_size,
        items=[OrderOut(
            id=order.id, customer_id=order.customer_id, amount=order.amount,
            order_date=order.order_date, sales_id=order.sales_id, sales_name=name,
        ) for order, name in rows],
    )
