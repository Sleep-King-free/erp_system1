"""从虚构台账生成可打印的单据和核对答案，只读样表。"""
import json
import sqlite3
from contextlib import closing
from decimal import Decimal
from html import escape
from pathlib import Path
from uuid import uuid4

if __package__:
    from . import import_demo
else:
    import import_demo


def yuan(cents):
    return None if cents is None else f"{cents // 100}.{cents % 100:02}"


def samples(db):
    def line(code, qty, price=None):
        name, spec, unit = db.execute(
            "SELECT product_name,spec,unit FROM materials WHERE code=?", (code,)
        ).fetchone()
        return dict(product_name=name, spec=spec, unit=unit, quantity=str(qty),
                    unit_price=yuan(price), amount=yuan(qty * price if price is not None else None))

    def supplier(code):
        return db.execute("SELECT name FROM suppliers WHERE code=?", (code,)).fetchone()[0]

    def document(no, kind, day, partner, rows, note):
        if not rows:
            raise ValueError(f"{no} 没有对应流水")
        amounts = [r["amount"] for r in rows]
        total = None if None in amounts else format(sum(map(Decimal, amounts)), ".2f")
        return dict(document_no=no, document_type=kind, document_date=day, partner_name=partner,
                    total_amount=total, status="PENDING", items=rows, remark=note)

    # 入库表没有采购价，示例成本独立设定，不借用销售价。
    prices = {"M01": 1850, "M02": 4200}
    purchase = [line(code, qty, prices[code]) for code, qty in db.execute(
        "SELECT material,change_qty FROM movements WHERE code IN ('T001','T002') ORDER BY code")]
    yield document("DEMO-PO01", "采购清单", "2026-12-01", supplier("V01"), purchase,
                   "按规格分箱，请随货附质检单。")
    yield document("DEMO-RF01", "询价函", "2026-12-12", supplier("V02"),
                   [line("M03", 24), line("M04", 4)], "请分别报价，并注明交货周期。")
    for order in ("SO001", "SO008"):
        shipments = db.execute("""
            SELECT t.day,o.customer_id,t.material,-t.change_qty,l.price_cents
            FROM movements t JOIN lines l USING(order_no,line_no)
            JOIN orders o ON o.code=t.order_no
            WHERE t.order_no=? ORDER BY t.code""", (order,)).fetchall()
        if len({r[0] for r in shipments}) != 1:
            raise ValueError(f"{order} 需要同一天的出库流水")
        day, customer = shipments[0][:2]
        yield document("DEMO-"+order, "送货单", day, f"模拟客户 {customer}",
                       [line(*r[2:]) for r in shipments], f"关联订单 {order}，按本次实发数量签收。")


def render(doc):
    def cell(value):
        return escape(value or "")

    fields = ("product_name", "spec", "unit", "quantity", "unit_price", "amount")
    rows = "".join("<tr>" + "".join(f"<td>{cell(item[k])}</td>" for k in fields)
                   + "</tr>" for item in doc["items"])
    return f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<title>{cell(doc['document_type'])} · {cell(doc['document_no'])}</title>
<style>
html{{color-scheme:only light;background:#fff}}
*{{box-sizing:border-box}}body{{margin:0;background:#fff;color:#162e37;font:18px/1.6 'Microsoft YaHei',sans-serif}}
main{{max-width:1000px;margin:auto;padding:44px 52px}}
header,section,footer{{display:flex;justify-content:space-between;align-items:center}}
header{{border-top:6px solid #166358;padding-top:16px;color:#166358;font-weight:bold}}
header span{{font-weight:normal;font-size:16px}}h1{{text-align:center;letter-spacing:8px;margin:22px 0}}
section{{margin:8px 0}}table{{border-collapse:collapse;width:100%;margin:22px 0;font-variant-numeric:tabular-nums}}
td,th{{border:1px solid #829a96;padding:14px 12px;text-align:right;height:60px;min-width:90px}}
td:nth-child(-n+3),th:nth-child(-n+3){{text-align:left}}th,tfoot{{background:#e7f2ef}}
tfoot td:last-child{{text-align:right;font-weight:bold}}footer{{margin-top:42px;padding-top:14px;border-top:1px solid #829a96;color:#43635d;font-size:16px}}
@page{{size:A4 landscape;margin:10mm}}@media print{{main{{padding:8px}}}}
</style><main><header>智企盈辉　/　照明业务样表<span>模拟数据 · 仅供测试</span></header>
<h1>{cell(doc['document_type'])}</h1>
<section>对方单位：{cell(doc['partner_name'])}<span>日期：{cell(doc['document_date'])}</span></section>
<section>单号：{cell(doc['document_no'])}<span>金额单位：人民币元</span></section>
<table><thead><tr><th>品名</th><th>规格</th><th>单位</th><th>数量</th><th>单价</th><th>金额</th></tr></thead>
<tbody>{rows}</tbody><tfoot><tr><td colspan="5">金额合计</td><td>{cell(doc['total_amount'])}</td></tr></tfoot></table>
<div>备注：{cell(doc['remark'])}</div><footer>经办人：________________<span>复核人：________________</span></footer></main></html>"""


if __name__ == "__main__":
    with closing(sqlite3.connect(":memory:")) as db:
        import_demo.load(db)
        docs = list(samples(db))
    folder = Path(__file__).resolve().parents[2] / "build" / ("documents-" + uuid4().hex)
    folder.mkdir(parents=True)
    for doc in docs:
        with (folder / (doc["document_no"] + ".html")).open("x", encoding="utf-8") as f:
            f.write(render(doc))
    with (folder / "answers.json").open("x", encoding="utf-8") as f:
        json.dump(docs, f, ensure_ascii=False, indent=2)
    print(folder)
