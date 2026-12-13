"""模拟小程序三个页面的真实请求序列，验证接口契约对得上。

跑法（在 server 目录下）：
    .venv/Scripts/python.exe ../miniapp/simulate-miniapp.py

注意：会真写库，跑完自动清理自己造的数据（document_no 以 MINIAPP-TEST 开头）。
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent / "server"))

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.db.session import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402

client = TestClient(app)
ok = 0
fail = 0


def check(name, cond, extra=""):
    global ok, fail
    if cond:
        ok += 1
        print(f"[OK]   {name}" + (f"  | {extra}" if extra else ""))
    else:
        fail += 1
        print(f"[FAIL] {name}" + (f"  | {extra}" if extra else ""))


print("=" * 60)
print("模拟小程序流程")
print("=" * 60)

# ---------- 登录页 ----------
print("\n--- 页面：login ---")
r = client.post(
    "/api/v1/auth/login",
    data={"username": "sales1", "password": "123456", "grant_type": "password"},
)
check("登录（表单格式）返回 200", r.status_code == 200, f"status={r.status_code}")
token = r.json().get("access_token", "")
check("拿到 access_token", bool(token), token[:24] + "..." if token else "")
auth = {"Authorization": f"Bearer {token}"}

# ---------- 上传页：入账（识别接口要真图片，这里只验入账这一段） ----------
print("\n--- 页面：upload -> 保存 ---")
# 小程序 save() 实际发出的 payload（字段名照 upload.js 里的 payload）
payload = {
    "document_type": "采购单",
    "document_date": "2026-12-13",
    "partner_name": "小程序测试供应商",
    "document_no": "MINIAPP-TEST-001",
    "total_amount": "82125",
    "remark": None,
    "status": "PENDING",
    "items": [
        {"product_name": "货品A", "quantity": "165", "unit_price": "105", "amount": "17325"},
        {"product_name": "货品B", "quantity": "400.5", "unit_price": "162", "amount": "64800"},
    ],
}
r = client.post("/api/v1/documents", json=payload)
check("入账返回 201", r.status_code == 201, f"status={r.status_code}")
doc = r.json() if r.status_code == 201 else {}
check("返回里有 id", isinstance(doc.get("id"), int), f"id={doc.get('id')}")
check("total_amount 是 82125.00", doc.get("total_amount") == "82125.00", repr(doc.get("total_amount")))
check("返回带明细 2 行", len(doc.get("items", [])) == 2, f"{len(doc.get('items', []))} 行")

# ---------- 列表页 ----------
print("\n--- 页面：list ---")
r = client.get("/api/v1/documents", params={"page": 1, "page_size": 20})
lst = r.json()
check("列表返回 200", r.status_code == 200, f"status={r.status_code}")
check("含 total / page / page_size / items 四个键",
      all(k in lst for k in ("total", "page", "page_size", "items")), str(list(lst.keys())))
check("total 是数字", isinstance(lst.get("total"), int), f"total={lst.get('total')}")
mine = [x for x in lst.get("items", []) if x.get("document_no") == "MINIAPP-TEST-001"]
check("刚入账那张能在列表里查到", len(mine) == 1, f"{len(mine)} 条")

# 列表页按类型筛选
r = client.get("/api/v1/documents", params={"page": 1, "page_size": 20, "document_type": "采购单"})
check("按「采购单」筛选返回 200", r.status_code == 200, f"total={r.json().get('total')}")

# ---------- 详情页 ----------
print("\n--- 页面：detail ---")
doc_id = doc.get("id")
r = client.get(f"/api/v1/documents/{doc_id}")
d = r.json() if r.status_code == 200 else {}
check("详情返回 200", r.status_code == 200, f"status={r.status_code}")
check("详情带明细", len(d.get("items", [])) == 2, f"{len(d.get('items', []))} 行")
check("详情有 document_type", bool(d.get("document_type")), d.get("document_type"))
check("详情有 created_at", bool(d.get("created_at")), d.get("created_at"))
# 小程序 detail.js 会做 created_at.replace('T',' ') —— 确认它有 T
check("created_at 含 T 可被替换", "T" in (d.get("created_at") or ""), d.get("created_at"))

# 明细字段名是否与 detail.wxml 用的一致
if d.get("items"):
    it = d["items"][0]
    need = ["line_no", "product_name", "quantity", "unit_price", "amount", "is_valid"]
    missing = [k for k in need if k not in it]
    check("明细字段齐全（detail.wxml 用到的）", not missing, f"缺 {missing}" if missing else "全在")

# ---------- 错误分支 ----------
print("\n--- 错误分支（小程序要能正确显示提示） ---")
r = client.get("/api/v1/documents/99999")
check("不存在的单据返回 404", r.status_code == 404, f"status={r.status_code}")
check("404 有 detail 文字（小程序要显示它）",
      isinstance(r.json().get("detail"), str), r.json().get("detail"))

r = client.post("/api/v1/documents", json=dict(payload))
check("单据号重复返回 409", r.status_code == 409, f"status={r.status_code}")
check("409 有 detail 文字", isinstance(r.json().get("detail"), str), r.json().get("detail"))

# ---------- 清理 ----------
print("\n--- 清理测试数据 ---")
db = SessionLocal()
try:
    db.execute(
        text(
            "DELETE FROM document_items WHERE document_id IN "
            "(SELECT id FROM documents WHERE document_no LIKE 'MINIAPP-TEST%')"
        )
    )
    db.execute(text("DELETE FROM documents WHERE document_no LIKE 'MINIAPP-TEST%'"))
    db.commit()
    left = db.execute(text("SELECT COUNT(*) FROM documents")).scalar()
    print(f"清理完成，documents 剩余 {left} 行")
finally:
    db.close()

print("\n" + "=" * 60)
print(f"结果：通过 {ok}，失败 {fail}")
print("=" * 60)
sys.exit(0 if fail == 0 else 1)
