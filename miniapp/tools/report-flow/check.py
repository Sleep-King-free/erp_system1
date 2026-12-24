"""独立进程运行小程序报告联调。所有请求只进入内存中的 FastAPI。"""
import json
import shutil
import secrets
import subprocess
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

HERE = Path(__file__).resolve().parent
NODE = shutil.which("node")
if not NODE or not __debug__:
    raise SystemExit("需要 Node.js 和启用断言的 Python。")
sys.path.insert(0, str(HERE.parents[2] / "server"))
# 在加载任何项目模块之前替换配置和模型服务，不加载 .env。
config = ModuleType("app.core.config")
config.settings = SimpleNamespace(
    DATABASE_URL="sqlite://", SECRET_KEY=secrets.token_urlsafe(32),
    ALGORITHM="HS256", ACCESS_TOKEN_EXPIRE_MINUTES=10,
)
sys.modules[config.__name__] = config
ai = ModuleType("app.services.ai_service")
inputs = []


def analyze(text):
    inputs.append(text)
    if len(inputs) == 3:
        raise RuntimeError("模拟模型不可用")
    return {
        "summary": f"模拟分析 {len(inputs)}",
        "fields": [dict(field_key="budget", value="三万元以内",
                        credibility=90 if len(inputs) == 1 else 60,
                        source_text="预算三万元以内")],
    }


ai.generate_analysis_report = analyze
sys.modules[ai.__name__] = ai

from app.api.v1 import audit, chat, customer, order, report
from app.core.security import create_access_token
from app.db.session import Base, get_db
from app.models import (AnalysisField, AnalysisReport, AuditTask, Customer,
                        CustomerTag, Tag, TagRule, User)

engine = create_engine("sqlite://", poolclass=StaticPool,
                       connect_args={"check_same_thread": False})
Base.metadata.create_all(engine)


def database():
    with Session(engine) as session:
        yield session


app = FastAPI()
app.dependency_overrides[get_db] = database
for module in (customer, chat, order, report, audit):
    app.include_router(module.router)

with Session(engine) as db:
    db.add_all(User(id=i, username=f"fixture{i}", password_hash="unused", role="SALES")
               for i in (1, 2))
    db.add(User(id=3, username="fixture-admin", password_hash="unused", role="ADMIN"))
    db.add(Tag(id=1, name="预算已知"))
    db.flush()
    db.add(TagRule(keyword="预算", tag_id=1))
    db.add_all(Customer(id=i, name=f"模拟客户{i}", owner_id=i) for i in (1, 2))
    db.commit()

# JWT 只在本进程中使用，标准流只传虚构业务数据。
headers = {"Authorization": "Bearer " + create_access_token(1, "SALES")}
returned = []
with TestClient(app) as client:
    with subprocess.Popen(
        [NODE, str(HERE / "page.cjs")], stdin=subprocess.PIPE,
        stdout=subprocess.PIPE, text=True, encoding="utf-8",
    ) as page:
        try:
            for line in page.stdout:
                req = json.loads(line)
                method, path = req["method"], req["path"]
                assert path.startswith("/api/v1/") and method in ("GET", "POST")
                payload = {"params" if method == "GET" else "json": req.get("data")}
                response = client.request(method, path, headers=headers, **payload)
                body = response.json()
                if path.startswith("/api/v1/reports/") and response.status_code == 201:
                    returned.append(len(body["fields"]))
                page.stdin.write(json.dumps(dict(statusCode=response.status_code, data=body)) + "\n")
                page.stdin.flush()
        finally:
            page.stdin.close()
        if page.wait() != 0:
            raise SystemExit("小程序页面校验失败")
    tasks_url = "/api/v1/audit/tasks"
    assert client.get(tasks_url).status_code == 401
    assert client.get(tasks_url, headers=headers).status_code == 403
    admin = {"Authorization": "Bearer " + create_access_token(3, "ADMIN")}
    response = client.get(tasks_url, headers=admin)
    assert response.status_code == 200
    tasks = response.json()
    assert all(task["status"] == "PENDING" for task in tasks)

first = "客户：预算三万元以内"
both = first + "\n销售：周四演示"
assert inputs == [first, both, both], "模型输入与已保存的聊天不一致"
with Session(engine) as db:
    reports = db.scalars(select(AnalysisReport).order_by(AnalysisReport.version)).all()
    assert [r.version for r in reports] == [1, 2, 3]
    assert all(r.customer_id == 1 for r in reports)
    assert reports[0].summary == "模拟分析 1" and reports[1].summary == "模拟分析 2"
    assert db.query(CustomerTag).filter_by(customer_id=1, tag_id=1).count() == 1
    pending = db.scalars(select(AuditTask.report_id).where(AuditTask.status == "PENDING")).all()
    assert sorted(pending) == sorted([reports[1].id, reports[2].id])
    assert sorted(task["report_id"] for task in tasks) == sorted(pending)
    assert len({task["id"] for task in tasks}) == len(tasks)
    print("PASS 待审核列表：未登录 401、销售 403、管理员 200，任务与数据库一致")
    stored = [db.query(AnalysisField).filter_by(report_id=r.id).count() for r in reports]
    assert stored == [1, 1, 0]
print("PASS 聊天聚合、版本保留、标签去重、审核分流、降级")
print("字段数量，数据库", stored, "接口响应", returned)
if returned != stored:
    print("待修复：报告响应缺少已保存的字段依据。")
    sys.exit(2)
print("PASS 字段数量一致")
