"""Run: python -m unittest discover -s tests -p test_document_update.py

Uses an isolated SQLite memory database; never edits the development database.
"""
import unittest
from decimal import Decimal

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.v1.document import router
from app.db.session import Base, get_db
from app.models import Document, DocumentItem


class DocumentUpdateTest(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        doc = Document(document_type='询价函', partner_name='测试单位', total_amount=Decimal('10'), status='PENDING')
        other = Document(document_type='采购单', document_no='USED', status='PENDING')
        self.db.add_all([doc, other])
        self.db.flush()
        self.id = doc.id
        self.db.add(DocumentItem(document_id=doc.id, line_no=1, product_name='测试明细', quantity=1, unit_price=10, amount=10, is_valid=True))
        self.db.commit()
        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_db] = lambda: self.db
        self.client = TestClient(app)
        self.url = f'/api/v1/documents/{self.id}'
        self.payload = dict(document_type='询价函', partner_name='修改单位', document_no=None,
                            document_date='2024-09-20', total_amount='12.50', status='CONFIRMED', remark='人工核对')

    def tearDown(self):
        self.client.close()
        self.db.close()
        self.engine.dispose()

    def test_update_preserves_identity_and_items(self):
        before = self.client.get(self.url).json()
        response = self.client.put(self.url, json=self.payload)
        self.assertEqual(response.status_code, 200, response.text)
        after = self.client.get(self.url).json()
        self.assertEqual(after['id'], before['id'])
        self.assertEqual(after['created_at'], before['created_at'])
        self.assertEqual(after['items'], before['items'])
        self.assertEqual(after['total_amount'], '12.50')
        self.assertEqual(after['status'], 'CONFIRMED')
        self.assertEqual(after['partner_name'], '修改单位')
        self.assertEqual(self.client.get('/api/v1/documents').json()['total'], 2)

    def test_invalid_input_does_not_change_record(self):
        before = self.client.get(self.url).json()
        for patch in [{'total_amount': '-1'}, {'total_amount': 'NaN'}, {'total_amount': 'abc'},
                      {'total_amount': '1.001'}, {'total_amount': '1000000000000'},
                      {'document_date': '2023-02-29'}, {'status': 'BAD'}, {'partner_name': ' '},
                      {'document_type': ''}, {'items': []}, {'created_by': 9}]:
            with self.subTest(patch=patch):
                response = self.client.put(self.url, json={**self.payload, **patch})
                self.assertEqual(response.status_code, 422, response.text)
                self.assertEqual(self.client.get(self.url).json(), before)

    def test_conflict_missing_and_clear(self):
        self.assertEqual(self.client.put(self.url, json={**self.payload, 'document_no': 'USED'}).status_code, 409)
        self.assertEqual(self.client.put('/api/v1/documents/9999', json=self.payload).status_code, 404)
        response = self.client.put(self.url, json={**self.payload, 'total_amount': None, 'document_date': None, 'remark': ' ', 'document_no': ' '})
        self.assertEqual(response.status_code, 200)
        for key in ['total_amount', 'document_date', 'remark', 'document_no']:
            self.assertIsNone(response.json()[key])


if __name__ == '__main__':
    unittest.main()
