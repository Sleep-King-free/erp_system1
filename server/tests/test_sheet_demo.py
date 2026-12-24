"""仅测试虚拟样表与内存 SQLite，不加载应用配置。"""
import sqlite3
import unittest

from tools.sheet_demo import import_demo as demo


class SheetDemoTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)

    def test_totals_and_partial_delivery(self):
        demo.load(self.db)
        self.assertEqual(self.db.execute(
            "SELECT count(*),sum(amount_cents) FROM orders").fetchone(), (8, 524700))
        self.assertEqual(self.db.execute(
            "SELECT amount_cents FROM orders WHERE code='SO001'").fetchone(), (120000,))
        self.assertEqual(self.db.execute(
            "SELECT order_no,line_no,remaining FROM fulfillment WHERE remaining>0").fetchall(),
            [('SO008', 1, 6)])
        self.assertEqual(dict(self.db.execute("SELECT code,balance FROM stock")),
                         dict(M01=40, M02=4, M03=24, M04=3, M05=2, M06=2))
        self.assertEqual(self.db.execute("PRAGMA foreign_key_check").fetchall(), [])
        self.assertIn("5,247.00", demo.preview(self.db))

    def test_invalid_batch_rolls_back(self):
        cases = [
            (2, 1, 5, "重名供应商", "供应商"),
            (3, 1, 1, "1", "订单行重复"),
            (3, 1, 2, "102", "不一致"),
            (3, 0, 5, "M99", "未在"),
            (3, 0, 7, "3.001", "单价"),
            (3, 0, 4, "2026-02-29", "day"),
            (4, 6, 2, "M02", "不匹配"),
            (4, 0, 4, "1", "库存不足"),
            (4, 6, 1, "2026-12-01", "早于"),
            (4, 14, 4, "13", "超过订单"),
            (4, 17, 0, "T001", "UNIQUE"),
        ]
        for sheet, row, col, value, message in cases:
            with self.subTest(sheet=sheet, row=row, reason=message):
                def source(number):
                    records = list(demo.read_rows(number))
                    if number == sheet:
                        records[row][col] = value
                    return records

                # 调低首笔入库数量后，直到第 8 行首次出库时才出现负库存。
                error_line = 8 if message == "库存不足" else row + 2
                with self.assertRaisesRegex(ValueError, f"Sheet {sheet} 第 {error_line} 行.*{message}"):
                    demo.load(self.db, source)
                self.assertEqual(self.db.execute("SELECT name FROM sqlite_master").fetchall(), [])

    def test_refuse_nonempty_database(self):
        demo.load(self.db)
        with self.assertRaisesRegex(ValueError, "空库"):
            demo.load(self.db)
        self.assertEqual(self.db.execute("SELECT count(*) FROM orders").fetchone()[0], 8)

    def test_preview_escapes_content(self):
        def source(number):
            rows = list(demo.read_rows(number))
            if number == 2:
                rows[0][1] = "<b>样品</b>"
            return rows
        demo.load(self.db, source)
        self.assertIn("&lt;b&gt;样品&lt;/b&gt;", demo.preview(self.db))
