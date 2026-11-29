"""重置数据库脚本：删除所有表并重建，再插入测试数据。

在 server 目录下执行（使用项目 Python 环境，如 D:\\anaconda\\envs\\erp_env）：
    python -m app.db.reset_db

警告：会清空 erp_demo 库中的所有表和数据，仅用于开发/演示阶段。
"""
from sqlalchemy import text

from app import models  # noqa: F401  导入模型以注册到 Base.metadata
from app.db.seed_data import seed
from app.db.session import Base, engine


def _drop_all_tables() -> None:
    """删除当前数据库中的所有表（含 ORM 已移除的旧表，如 profile_snapshots）。"""
    with engine.begin() as conn:
        conn.execute(text("SET FOREIGN_KEY_CHECKS=0"))
        tables = conn.execute(text("SHOW TABLES")).scalars().all()
        for table in tables:
            conn.execute(text(f"DROP TABLE IF EXISTS `{table}`"))
        conn.execute(text("SET FOREIGN_KEY_CHECKS=1"))


def reset() -> None:
    print("开始删除所有表 ...")
    _drop_all_tables()
    print("已删除所有表，重新创建最新表结构 ...")
    Base.metadata.create_all(bind=engine)
    print("表结构已重建，开始插入测试数据 ...")
    seed()
    print("数据库重置完成。")


if __name__ == "__main__":
    reset()
