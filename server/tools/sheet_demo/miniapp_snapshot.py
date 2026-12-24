"""输出只读模拟台账 JS 到标准输出，不读取业务库。"""
import json
import sqlite3
from contextlib import closing

from import_demo import load, money


def snapshot(db):
    db.row_factory = sqlite3.Row
    materials = [dict(row) for row in db.execute("SELECT * FROM stock ORDER BY code")]
    movements = [dict(row) for row in db.execute("""
        SELECT t.code,t.day,t.material,t.change_qty AS delta,t.order_no,m.product_name,m.unit
        FROM movements t JOIN materials m ON m.code=t.material ORDER BY t.rowid DESC""")]
    orders = []
    total = 0
    for row in db.execute("SELECT * FROM orders ORDER BY order_date DESC,code"):
        lines = []
        for item in db.execute("""
            SELECT l.line_no,l.material,l.quantity,l.price_cents,m.product_name,m.unit,
                   m.spec,m.supplier,f.remaining
            FROM lines l JOIN materials m ON m.code=l.material
            JOIN fulfillment f USING(order_no,line_no)
            WHERE l.order_no=? ORDER BY l.line_no""", (row["code"],)):
            line = dict(item)
            cents = line.pop("price_cents")
            line.update(price=money(cents), amount=money(cents * line["quantity"]))
            lines.append(line)
        order = dict(row)
        cents = order.pop("amount_cents")
        total += cents
        order.update(amount=money(cents), lines=lines, pending=any(i["remaining"] for i in lines))
        orders.append(order)
    return dict(total=money(total), materials=materials, orders=orders, movements=movements)


if __name__ == "__main__":
    with closing(sqlite3.connect(":memory:")) as db:
        load(db)
        print("// 仅含虚构样表。由 server/tools/sheet_demo/miniapp_snapshot.py 生成。")
        print("module.exports = " + json.dumps(snapshot(db), ensure_ascii=False, indent=2) + ";")
