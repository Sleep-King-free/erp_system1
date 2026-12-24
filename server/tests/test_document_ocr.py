"""离线回放虚构模型响应，测试识别接口、入账和人工修改，不连接模型。"""
import json
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.v1.document import router
from app.db.session import Base, get_db
from app.models import Document, DocumentItem
from app.services import ocr_service

URL = "/api/v1/documents"


class DocumentOcrTest(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_db] = lambda: self.db
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def recognize(self, raw, content=None):
        settings = SimpleNamespace(AI_API_KEY="offline", AI_MODEL="fixture", AI_BASE_URL="https://offline.invalid")
        with patch.object(ocr_service, "settings", settings), patch("httpx.Client") as model:
            response = model.return_value.__enter__.return_value.post.return_value
            response.json.return_value = {"choices": [{"message": {
                "content": json.dumps(raw, ensure_ascii=False) if content is None else content
            }}]}
            return self.client.post(URL + "/recognize", files={"file": ("fixture.png", b"stub", "image/png")})

    def test_recognize_review_save_edit(self):
        for i, (kind, day, amount, expected) in enumerate([
            ("采购清单", "2026-12-01", "￥ 1，200.00 元", "1200.00"),
            ("询价函", "2024-02-29", "82,125", "82125.00"),
            ("发票", "2026-12-12", 0, "0.00"),
            ("送货单", "2026-12-18", "0.01", "0.01"),
        ]):
            with self.subTest(kind=kind):
                raw = {"单据类型": kind, "日期": day, "对方单位": "模拟灯饰", "金额合计": amount,
                       "明细": [{"品名": "样品", "数量": 1, "单价": amount, "金额": amount},
                              {"品名": "待补", "数量": None}, {"品名": "零数量", "数量": 0}]}
                result = self.recognize(raw)
                self.assertEqual(result.status_code, 200)
                self.assertEqual(self.db.query(Document).count(), i)
                created = self.client.post(URL, json=result.json())
                self.assertEqual(created.status_code, 201, created.text)
                doc = created.json()
                self.assertEqual(doc["total_amount"], expected)
                self.assertEqual(doc["items"][0]["amount"], expected)
                self.assertEqual([line["is_valid"] for line in doc["items"]], [True, False, True])
                self.assertIsNone(doc["items"][1]["quantity"])
                self.assertEqual(doc["items"][2]["quantity"], "0.000")
                path = URL + "/" + str(doc["id"])
                edit = {k: doc[k] for k in ("document_type", "document_no", "partner_name", "total_amount")}
                edit.update(document_date="2026-12-20", status="CONFIRMED", remark="模拟复核")
                self.assertEqual(self.client.put(path, json=edit).status_code, 200)
                saved = self.client.get(path).json()
                self.assertEqual(saved["document_date"], "2026-12-20")
                self.assertEqual(saved["items"], doc["items"])
                self.assertEqual(saved["remark"], "模拟复核")

    def test_reject_invalid_numbers_before_insert(self):
        payload = {"document_type": "采购单", "partner_name": "模拟灯饰"}
        for value in ["NaN", "Infinity", "1,2", "3 4", "3.456", "1000000000000", "1e6", "未识别"]:
            with self.subTest(value=value):
                result = self.recognize({"单据类型":"发票", "金额合计":value})
                self.assertEqual(result.json()["total_amount"], value)
                self.assertEqual(self.client.post(URL, json=result.json()).status_code, 422)
        for bad in [{"quantity":"0.1234"}, {"quantity":"1000000000"}, {"amount":"1.005"}, {"unit_price":"5元"}]:
            result = self.client.post(URL, json={**payload, "items":[{"quantity":"2"}, bad]})
            self.assertEqual(result.status_code, 422)
            self.assertEqual(result.json()["detail"][0]["loc"][1:3], ["items", 1])
        self.assertEqual(self.db.query(Document).count(), 0)
        self.assertEqual(self.db.query(DocumentItem).count(), 0)

    def test_unreadable_or_malformed_model_output(self):
        for raw in [[], None, {"明细":{}}, {"明细":[{}, "坏行"]}]:
            self.assertEqual(self.recognize(raw).status_code, 502)
        for body in ["not json", 42, {}]:
            self.assertEqual(self.recognize({}, body).status_code, 502)
        blank = self.recognize({}, '```json\n{"单据类型":"","明细":[]}\n```').json()
        self.assertEqual(blank["items"], [])
        self.assertEqual(self.client.post(URL, json=blank).status_code, 422)
        self.assertEqual(self.db.query(Document).count(), 0)

    def test_empty_file_rejected_before_model(self):
        with patch("app.api.v1.document.recognize_document") as recognize:
            result = self.client.post(URL + "/recognize", files={"file":("empty.png", b"", "image/png")})
            self.assertEqual(result.status_code, 400)
            recognize.assert_not_called()
