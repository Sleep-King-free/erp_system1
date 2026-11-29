"""客户接口。"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.auth import get_current_user
from app.db.session import get_db
from app.models import Customer, User
from app.schemas.customer import CustomerCreate, CustomerOut, CustomerUpdate

router = APIRouter(prefix="/api/v1", tags=["customer"])


def _check_owner(customer: Customer, user: User) -> None:
    """数据隔离：SALES 只能访问本人名下客户。"""
    if user.role != "ADMIN" and customer.owner_id != user.id:
        raise HTTPException(status_code=403, detail="无权访问该客户")


@router.post("/customers", response_model=CustomerOut, status_code=201)
def create_customer(
    payload: CustomerCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """新增客户：SALES 强制归属本人，ADMIN 可指定 owner_id。"""
    data = payload.model_dump()
    if user.role != "ADMIN":
        data["owner_id"] = user.id
    customer = Customer(**data)
    db.add(customer)
    db.commit()
    db.refresh(customer)
    return customer


@router.get("/customers", response_model=list[CustomerOut])
def list_customers(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """客户列表：SALES 只看本人名下，ADMIN 看全部。"""
    query = select(Customer)
    if user.role != "ADMIN":
        query = query.where(Customer.owner_id == user.id)
    return db.scalars(query.order_by(Customer.id)).all()


@router.get("/customers/{customer_id}", response_model=CustomerOut)
def get_customer(
    customer_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """客户详情。"""
    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=404, detail="客户不存在")
    _check_owner(customer, user)
    return customer


@router.put("/customers/{customer_id}", response_model=CustomerOut)
def update_customer(
    customer_id: int,
    payload: CustomerUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """更新客户（含 importance_level 分级修改）。"""
    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=404, detail="客户不存在")
    _check_owner(customer, user)
    data = payload.model_dump(exclude_unset=True)
    if user.role != "ADMIN":
        data.pop("owner_id", None)  # SALES 不能改归属
    for field, value in data.items():
        setattr(customer, field, value)
    db.commit()
    db.refresh(customer)
    return customer


@router.delete("/customers/{customer_id}", status_code=204)
def delete_customer(
    customer_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """删除客户。"""
    customer = db.get(Customer, customer_id)
    if customer is None:
        raise HTTPException(status_code=404, detail="客户不存在")
    _check_owner(customer, user)
    db.delete(customer)
    db.commit()
