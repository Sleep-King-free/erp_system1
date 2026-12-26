"""跨表核对模拟单据，使用内存数据库验证人工核对后的入账数据。"""
import json
import sqlite3
import unittest
from contextlib import closing

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.v1.document import router
from app.db.session import Base, get_db
from tools.sheet_demo import documents, import_demo


class SampleTest(unittest.TestCase):
    def setUp(self):
        with closing(sqlite3.connect(":memory:")) as db:
            import_demo.load(db)
            self.docs = list(documents.samples(db))

    def test_sheet_values_and_print(self):
        answers = import_demo.HERE / "examples" / "answers.json"
        self.assertEqual(json.loads(answers.read_text(encoding="utf-8")), self.docs)
        purchase, inquiry, full, partial = self.docs
        self.assertEqual(purchase["total_amount"], "1950.00")
        self.assertIsNone(inquiry["total_amount"])
        self.assertTrue(all(r["unit_price"] is None and r["amount"] is None for r in inquiry["items"]))
        self.assertEqual(full["total_amount"], "1200.00")
        self.assertEqual(partial["items"][0]["quantity"], "6")
        self.assertEqual(partial["total_amount"], "210.00")
        for doc in self.docs:
            image = answers.parent / (doc["document_no"] + ".png")
            with image.open("rb") as f:
                self.assertEqual(f.read(8), b"\x89PNG\r\n\x1a\n")
            html = documents.render(doc)
            self.assertIn("模拟数据", html)
            self.assertNotIn("None", html)
            self.assertIn(doc["document_no"], html)
            self.assertNotIn("<script>", documents.render({**doc, "remark": "<script>"}))

    def test_save_once(self):
        engine = create_engine("sqlite://", poolclass=StaticPool,
                               connect_args={"check_same_thread": False})
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        app = FastAPI()
        app.include_router(router)
        with Session(engine) as session, TestClient(app) as client:
            app.dependency_overrides[get_db] = lambda: session
            url = "/api/v1/documents"
            for doc in self.docs:
                result = client.post(url, json=doc)
                self.assertEqual(result.status_code, 201, result.text)
                stored = client.get(f"{url}/{result.json()['id']}").json()
                self.assertEqual(stored["total_amount"], doc["total_amount"])
                self.assertEqual([i["amount"] for i in stored["items"]],
                                 [i["amount"] for i in doc["items"]])
                self.assertEqual(client.post(url, json=doc).status_code, 409)
            self.assertEqual(client.get(url).json()["total"], 4)
