"""订单查询回归测试，仅使用内存 SQLite 和虚构数据。"""
import unittest
from datetime import date
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.v1.auth import get_current_user
from app.api.v1.order import router
from app.db.session import Base, get_db
from app.models import Customer, Order, User


class OrderQueryTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.db.add_all([User(id=1, username='mock-sales-a', password_hash='unused', role='SALES'),
                         User(id=2, username='mock-sales-b', password_hash='unused', role='SALES')])
        self.db.flush()
        self.db.add_all([Customer(id=1, name='模拟甲', owner_id=1), Customer(id=2, name='模拟乙', owner_id=2),
                         Customer(id=3, name='模拟空客户', owner_id=1)])
        self.db.flush()
        self.db.add_all([Order(id=1, customer_id=1, amount='12.50', order_date=date(2026, 1, 1), sales_id=1),
                         Order(id=2, customer_id=1, amount='8.00', order_date=date(2026, 2, 1), sales_id=2),
                         Order(id=3, customer_id=2, amount='999.00', order_date=date(2026, 2, 1), sales_id=2)])
        self.db.commit()
        self.user = SimpleNamespace(id=1, role='SALES')
        self.app = FastAPI()
        self.app.include_router(router)
        self.app.dependency_overrides[get_db] = lambda: self.db
        self.app.dependency_overrides[get_current_user] = lambda: self.user
        self.client = TestClient(self.app)

    def tearDown(self):
        self.client.close()
        self.db.close()
        self.engine.dispose()

    def test_owner_pagination_and_sales_name(self):
        result = self.client.get('/api/v1/customers/1/orders?page_size=1').json()
        self.assertEqual(result['total'], 2)
        self.assertEqual(result['items'][0]['id'], 2)
        self.assertEqual(result['items'][0]['sales_name'], 'mock-sales-b')
        self.assertEqual(result['items'][0]['amount'], '8.00')
        self.assertNotIn('password_hash', result['items'][0])
        second = self.client.get('/api/v1/customers/1/orders?page_size=1&page=2').json()
        self.assertEqual(second['items'][0]['id'], 1)
        self.assertEqual(self.client.get('/api/v1/customers/1/orders?page=9').json()['items'], [])

    def test_access_and_missing_customer(self):
        self.assertEqual(self.client.get('/api/v1/customers/2/orders').status_code, 403)
        self.user = SimpleNamespace(id=1, role='ADMIN')
        self.assertEqual(self.client.get('/api/v1/customers/2/orders').json()['total'], 1)
        self.assertEqual(self.client.get('/api/v1/customers/999/orders').status_code, 404)
        self.assertEqual(self.client.get('/api/v1/customers/3/orders').json()['items'], [])

    def test_login_and_page_validation(self):
        for query in ['page=0', 'page_size=0', 'page_size=101']:
            self.assertEqual(self.client.get('/api/v1/customers/1/orders?' + query).status_code, 422)
        del self.app.dependency_overrides[get_current_user]
        self.assertEqual(self.client.get('/api/v1/customers/1/orders').status_code, 401)


if __name__ == '__main__':
    unittest.main()
