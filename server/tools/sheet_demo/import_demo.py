"""导入随附的三张虚拟业务表；只使用独立内存库，导出时仅新建文件。"""
import argparse
import csv
import re
import sqlite3
from collections import defaultdict
from datetime import date
from decimal import Decimal
from html import escape
from pathlib import Path
from uuid import uuid4

HERE = Path(__file__).resolve().parent
HEADERS = {
    2: "物料编号,品名,规格,单位,供应商编号,供应商名称",
    3: "订单号,行号,客户编号,业务员编号,订单日期,物料编号,数量,单价",
    4: "流水号,日期,物料编号,方向,数量,订单号,行号",
}
SCHEMA = """
CREATE TABLE suppliers(code TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE materials(code TEXT PRIMARY KEY, product_name TEXT, spec TEXT, unit TEXT,
                       supplier TEXT REFERENCES suppliers(code));
CREATE TABLE orders(code TEXT PRIMARY KEY, customer_id INTEGER, sales_id INTEGER,
                    order_date TEXT, amount_cents INTEGER NOT NULL);
CREATE TABLE lines(order_no TEXT REFERENCES orders(code), line_no INTEGER,
                   material TEXT REFERENCES materials(code), quantity INTEGER,
                   price_cents INTEGER, PRIMARY KEY(order_no,line_no));
CREATE TABLE movements(code TEXT PRIMARY KEY, day TEXT, material TEXT REFERENCES materials(code),
                       change_qty INTEGER, order_no TEXT, line_no INTEGER,
                       FOREIGN KEY(order_no,line_no) REFERENCES lines(order_no,line_no));
CREATE VIEW stock AS SELECT m.code, m.product_name, m.spec, m.unit, s.name AS supplier,
    coalesce(sum(t.change_qty),0) AS balance FROM materials m JOIN suppliers s ON m.supplier=s.code
    LEFT JOIN movements t ON t.material=m.code GROUP BY m.code;
CREATE VIEW fulfillment AS SELECT l.order_no,l.line_no,l.material,l.quantity,
    l.quantity+coalesce(sum(t.change_qty),0) AS remaining FROM lines l
    LEFT JOIN movements t USING(order_no,line_no) GROUP BY l.order_no,l.line_no;
"""


def check(condition, reason):
    if not condition:
        raise ValueError(reason)


def positive(value):
    check(re.fullmatch(r"[1-9][0-9]{0,8}", value), "编号、行号或数量应为 1 至 9 位正整数")
    return int(value)


def read_rows(number):
    path = HERE / f"sheet{number}.csv"
    check(path.resolve() == path and path.is_file(), f"Sheet {number} 路径异常")
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.reader(stream, strict=True)
        check(next(rows, None) == HEADERS[number].split(","), f"Sheet {number} 表头不匹配")
        yield from rows


def load(db, source=read_rows):
    """仅接收新建的内存库。表结构和三张表的数据在同一事务中完成。"""
    check(db.execute("PRAGMA database_list").fetchall() == [(0, "main", "")],
          "仅允许独立内存库")
    check(not db.execute("SELECT 1 FROM sqlite_master").fetchone(), "必须使用空库")
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA temp_store=MEMORY")
    suppliers, materials, orders, lines = {}, set(), {}, {}
    balances, shipped = defaultdict(int), defaultdict(int)
    last_day = ""
    with db:
        db.executescript("BEGIN;\n" + SCHEMA)
        for number, header in HEADERS.items():
            count = 0
            for count, raw in enumerate(source(number), 1):
                try:
                    row = [v.strip() for v in raw]
                    check(len(row) == len(header.split(",")), "列数不符")
                    check(all(row[:5] if number == 4 else row), "必填项为空")
                    if number == 2:
                        sku, name, spec, unit, vendor, company = row
                        check(sku not in materials, "物料编号重复")
                        check(suppliers.get(vendor, company) == company, "同一供应商编号对应多个名称")
                        if vendor not in suppliers:
                            db.execute("INSERT INTO suppliers VALUES (?,?)", (vendor, company))
                            suppliers[vendor] = company
                        db.execute("INSERT INTO materials VALUES (?,?,?,?,?)", row[:5])
                        materials.add(sku)
                        continue

                    day = row[4] if number == 3 else row[1]
                    check(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day), "日期应为 YYYY-MM-DD")
                    date.fromisoformat(day)
                    sku = row[5] if number == 3 else row[2]
                    check(sku in materials, "物料编号未在 Sheet 2 登记")
                    if number == 3:
                        order, line, customer, sales, _, _, qty, price = row
                        key = (order, positive(line))
                        check(key not in lines, "订单行重复")
                        meta = (positive(customer), positive(sales), day)
                        check(orders.get(order, meta) == meta, "同一订单的客户、业务员或日期不一致")
                        check(re.fullmatch(r"[0-9]{1,10}(\.[0-9]{1,2})?", price), "单价格式错误")
                        cents, quantity = int(Decimal(price) * 100), positive(qty)
                        check(0 < cents * quantity < 10**12, "金额超出订单范围")
                        if order not in orders:
                            db.execute("INSERT INTO orders VALUES (?,?,?,?,0)", (order, *meta))
                            orders[order] = meta
                        db.execute("INSERT INTO lines VALUES (?,?,?,?,?)", (*key, sku, quantity, cents))
                        db.execute("UPDATE orders SET amount_cents=amount_cents+? WHERE code=?",
                                   (cents * quantity, order))
                        total = db.execute("SELECT amount_cents FROM orders WHERE code=?", (order,)).fetchone()[0]
                        check(total < 10**12, "整单金额超出范围")
                        lines[key] = (sku, quantity)
                    else:
                        serial, _, _, direction, qty, order, line = row
                        check(day >= last_day, "流水须按日期升序排列")
                        last_day = day
                        delta = positive(qty)
                        if direction == "出库":
                            key = (order, positive(line))
                            check(key in lines and lines[key][0] == sku, "订单行不存在或物料不匹配")
                            check(day >= orders[order][2], "出库早于下单")
                            shipped[key] += delta
                            check(shipped[key] <= lines[key][1], "累计出库超过订单数量")
                            delta = -delta
                        else:
                            check(direction == "入库" and not order and not line, "方向错误或入库行关联了销售订单")
                        balances[sku] += delta
                        check(balances[sku] >= 0, "库存不足")
                        db.execute("INSERT INTO movements VALUES (?,?,?,?,?,?)",
                                   (serial, day, sku, delta, order or None, int(line) if line else None))
                except (ValueError, sqlite3.IntegrityError) as exc:
                    raise ValueError(f"Sheet {number} 第 {count+1} 行：{exc}") from exc
            check(count, f"Sheet {number} 无数据")


def money(cents):
    return f"{cents//100:,}.{cents%100:02d}"


def preview(db):
    def table(title, headers, rows):
        head = "".join(f"<th>{h}</th>" for h in headers.split())
        body = "".join("<tr>" + "".join(f"<td>{escape(str(v))}</td>" for v in row)
                       + "</tr>" for row in rows)
        return f"<h2>{title}</h2><div><table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>"

    count, amount = db.execute("SELECT count(*),sum(amount_cents) FROM orders").fetchone()
    data = db.execute("""SELECT o.code,o.order_date,o.customer_id,o.sales_id,o.amount_cents,
        max(f.remaining) FROM orders o JOIN fulfillment f ON o.code=f.order_no
        GROUP BY o.code ORDER BY o.order_date DESC,o.code""")
    orders = [(code, day, customer, sales, money(cents), "待发货" if left else "已发完")
              for code, day, customer, sales, cents, left in data]
    html = """<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>智企盈辉 · 模拟台账</title>
<style>
body{background:#f3f6f5;color:#163d34;margin:0 auto;padding:4%;max-width:1050px;font:15px/1.6 "Microsoft YaHei",sans-serif}
header{background:#103c34;color:white;padding:26px;border-radius:16px}strong{color:#ffe4a3}
h1{font-size:28px;margin:8px 0}h2{font-size:19px;margin:26px 0 8px}div{overflow:auto;border-radius:12px}
table{width:100%;border-collapse:collapse;background:white;white-space:nowrap;text-align:left}
td,th{padding:11px 15px;border-bottom:1px solid #e2ece8}th{background:#dfede7}tr:hover{background:#f2faf6}
</style><header><strong>智企盈辉　/　虚拟数据演示</strong><h1>灯饰订单与库存台账</h1>"""
    html += f"{count} 笔订单　·　合计 ¥ {money(amount)}　·　{sum(r[-1]=='待发货' for r in orders)} 笔待发完</header>"
    html += table("待发明细", "订单 行号 品名 待发数量 单位", db.execute("""
        SELECT f.order_no,f.line_no,m.product_name,f.remaining,m.unit
        FROM fulfillment f JOIN materials m ON f.material=m.code WHERE f.remaining>0"""))
    html += table("物料与供应商", "编号 品名 规格 单位 供应商 结存", db.execute("SELECT * FROM stock ORDER BY code"))
    html += table("订单汇总", "订单 日期 客户编号 业务员编号 金额（元） 发货状态", orders)
    details = db.execute("""SELECT l.order_no,l.line_no,m.product_name,l.quantity,l.price_cents
        FROM lines l JOIN materials m ON l.material=m.code ORDER BY l.order_no,l.line_no""")
    html += table("订单明细", "订单 行号 品名 数量 单价（元） 小计（元）",
                  [(code, line, name, qty, money(price), money(price*qty))
                   for code, line, name, qty, price in details])
    html += table("库存流水", "流水号 日期 物料 数量变化 订单 行号", db.execute("""
        SELECT code,day,material,change_qty,coalesce(order_no,'—'),coalesce(line_no,'—')
        FROM movements ORDER BY rowid"""))
    return html + "</html>"


def export(db):
    server = HERE.parents[1]
    root = server / "build"
    check(root.resolve() == root and not root.is_symlink(), "输出路径异常")
    root.mkdir(exist_ok=True)
    folder = root / ("sheet-demo-" + uuid4().hex)
    folder.mkdir()
    check(folder.resolve() == folder, "导出目录异常")
    with (folder / "demo.sqlite3").open("xb") as file:
        file.write(db.serialize())
    with (folder / "index.html").open("x", encoding="utf-8") as file:
        file.write(preview(db))
    return folder


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--export", action="store_true", help="在 server/build 下新建独立台账与网页")
    args = parser.parse_args()
    conn = sqlite3.connect(":memory:")
    try:
        load(conn)
        for name in ("suppliers", "materials", "orders", "lines", "movements"):
            print(name, conn.execute(f"SELECT count(*) FROM {name}").fetchone()[0])
        print("CNY", money(conn.execute("SELECT sum(amount_cents) FROM orders").fetchone()[0]))
        if args.export:
            print(export(conn))
    except (ValueError, csv.Error, sqlite3.Error, OSError) as error:
        parser.error(str(error))
    finally:
        conn.close()
