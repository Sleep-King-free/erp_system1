"""客户标签关联表模型。"""
from sqlalchemy import ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base


class CustomerTag(Base):
    __tablename__ = "customer_tags"

    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=True)
    customer_id: Mapped[int] = mapped_column(
        ForeignKey("customers.id"), nullable=False, index=True, comment="客户"
    )
    tag_id: Mapped[int] = mapped_column(
        ForeignKey("tags.id"), nullable=False, index=True, comment="标签"
    )
