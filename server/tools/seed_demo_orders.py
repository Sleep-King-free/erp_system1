"""订单联调专用虚构数据。默认预览并回滚；--apply 才提交。"""
import argparse
import json
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import engine
from app.models import Customer, Order, User

SOURCE = '订单联调模拟数据，不代表真实客户或成交'
SAMPLES = [
    ('【模拟数据】订单演示甲', [('2026-12-01', '1200.00'), ('2026-12-10', '800.00')]),
    ('【模拟数据】订单演示乙', [('2026-12-05', '350.00')]),
]


def seed(db, username):
    owner = db.scalar(select(User).where(User.username == username))
    if owner is None or owner.role != 'SALES':
        raise ValueError('指定的销售测试账号不存在或角色不符，未提交数据')
    report = {'new_customers': 0, 'new_orders': 0, 'customers': []}
    for name, orders in SAMPLES:
        matches = db.scalars(select(Customer).where(Customer.name == name)).all()
        if len(matches) > 1:
            raise ValueError('演示客户名称重复，请人工核对，未提交数据')
        customer = matches[0] if matches else None
        if customer is not None and (customer.owner_id != owner.id or customer.source != SOURCE):
            raise ValueError('同名客户并非本脚本演示数据，未提交数据')
        if customer is None:
            customer = Customer(name=name, owner_id=owner.id, source=SOURCE, industry='模拟行业', importance_level='普通')
            db.add(customer)
            db.flush()
            report['new_customers'] += 1
        order_ids = []
        for day, amount in orders:
            order_date, money = date.fromisoformat(day), Decimal(amount)
            row = db.scalar(select(Order).where(
                Order.customer_id == customer.id, Order.sales_id == owner.id,
                Order.order_date == order_date, Order.amount == money,
            ))
            if row is None:
                row = Order(customer_id=customer.id, sales_id=owner.id, order_date=order_date, amount=money)
                db.add(row)
                db.flush()
                report['new_orders'] += 1
            order_ids.append(row.id)
        report['customers'].append({'id': customer.id, 'name': name, 'order_ids': order_ids})
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--username', required=True)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    with Session(engine) as db:
        report = seed(db, args.username)
        if args.apply:
            db.commit()
        else:
            db.rollback()
        report['committed'] = args.apply
        print(json.dumps(report, ensure_ascii=False))
