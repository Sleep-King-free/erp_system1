"""管理台仅用内存 SQLite，校验权限、查询、金额核对和主表修改。"""
import unittest
from decimal import Decimal
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.v1.auth import get_current_user
from app.api.v1.document import router
from app.db.session import Base, get_db
from app.models import Document, DocumentItem

URL = "/api/v1/admin/documents"


class AdminDocumentsTest(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        for i in range(1, 14):
            self.db.add(Document(
                id=i, document_no=f"SO-{i:03}", partner_name="青禾_100%" if i == 1 else "青禾灯饰",
                document_type="采购单" if i % 2 else "销售单",
                total_amount={1:"17.00", 2:"0.00", 3:"9.00", 5:"1.01"}.get(i),
                status="CONFIRMED" if i <= 3 else "PENDING", source_image="private.png",
            ))
        self.db.flush()
        for i, qty, price, amount in [
            (1,"2","10","18"),(2,"0","1","0"),(3,None,"9","9"),
            (4,"1","2",None),(5,"1.005","1","1.01"),(6,"1",None,"3"),
        ]:
            self.db.add(DocumentItem(id=i, document_id=i, line_no=1, product_name="筒灯",
                                     quantity=qty, unit_price=price, amount=amount, is_valid=qty is not None))
        self.db.commit()
        self.app = FastAPI()
        self.app.include_router(router)
        self.app.dependency_overrides[get_db] = lambda: self.db
        self.user = SimpleNamespace(id=1, role="ADMIN")
        self.app.dependency_overrides[get_current_user] = lambda: self.user
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def test_roles(self):
        self.user.role = "SALES"
        for path in (URL, URL + "/1"):
            self.assertEqual(self.client.get(path).status_code, 403)
        del self.app.dependency_overrides[get_current_user]
        for path in (URL, URL + "/1"):
            self.assertEqual(self.client.get(path).status_code, 401)

    def test_filters_and_pages(self):
        first = self.client.get(URL).json()
        self.assertEqual(first["total"], 13)
        self.assertEqual(len(first["items"]), 10)
        self.assertNotIn("source_image", first["items"][0])
        last = self.client.get(URL, params={"page":2}).json()
        self.assertEqual([r["id"] for r in last["items"]], [3,2,1])
        for q in ["so-001", "_", "%", " 100% "]:
            self.assertEqual(self.client.get(URL, params={"q":q}).json()["total"], 1)
        result = self.client.get(URL, params={"q":"青禾","status":"CONFIRMED","document_type":"销售单"}).json()
        self.assertEqual([r["id"] for r in result["items"]], [2])
        self.assertEqual(self.client.get(URL, params={"q":"不存在"}).json()["items"], [])
        for params in [{"status":"BAD"},{"page":0},{"page_size":101}]:
            self.assertEqual(self.client.get(URL, params=params).status_code, 422)

    def test_review_is_read_only(self):
        data = self.client.get(URL + "/1").json()
        self.assertNotIn("source_image", data)
        self.assertEqual(data["item_total"], "18.00")
        self.assertEqual(data["difference"], "-1.00")
        self.assertIn("20.00", data["line_notes"]["1"])
        self.assertEqual(self.client.put(URL + "/1", json={}).status_code, 422)
        self.assertEqual(self.db.get(Document, 1).total_amount, Decimal("17.00"))
        self.assertEqual(self.db.get(DocumentItem, 1).amount, Decimal("18.00"))
        self.assertEqual(self.client.get(URL + "/999").status_code, 404)

    def test_admin_edit(self):
        path = URL + "/1"
        before = self.client.get(path).json()
        params = {"revision": before["revision"]}
        payload = dict(document_no="SO-001", partner_name="模拟单位", document_type="销售单",
                       document_date="2024-02-29", status="PENDING", total_amount="18.00", remark=None)
        def save(**changes):
            return self.client.put(path, params=params, json={**payload, **changes})
        self.user.role = "SALES"
        self.assertEqual(save().status_code, 403)
        override = self.app.dependency_overrides.pop(get_current_user)
        self.assertEqual(save().status_code, 401)
        self.app.dependency_overrides[get_current_user] = override
        self.user.role = "ADMIN"
        self.assertEqual(self.client.put(path, json=payload).status_code, 422)
        self.assertEqual(save(items=[]).status_code, 422)
        self.assertEqual(save(document_no="SO-002").status_code, 409)
        self.assertEqual(self.client.get(path).json(), before)
        result = save()
        self.assertEqual(result.status_code, 200, result.text)
        after = result.json()
        self.assertNotIn("source_image", after)
        self.assertEqual(after["items"], before["items"])
        self.assertEqual(after["difference"], "0.00")
        self.assertNotEqual(after["revision"], before["revision"])
        self.assertEqual(save(total_amount="99").status_code, 412)
        self.assertEqual(self.client.get(path).json(), after)

    def test_zero_missing_values_and_rounding(self):
        for i in [2,5]:
            data = self.client.get(f"{URL}/{i}").json()
            self.assertEqual(data["difference"], "0.00")
            self.assertFalse(data["line_notes"])
        for i in [3,4,7]:
            data = self.client.get(f"{URL}/{i}").json()
            self.assertIsNone(data["item_total"])
            self.assertIsNone(data["difference"])
        data = self.client.get(URL + "/6").json()
        self.assertEqual(data["item_total"], "3.00")
        self.assertIsNone(data["difference"])
        self.assertEqual(data["line_notes"]["6"], "缺少单价")
