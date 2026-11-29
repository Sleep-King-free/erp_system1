"""登录鉴权相关 Pydantic 模型。"""
from pydantic import BaseModel, ConfigDict


class Token(BaseModel):
    """登录成功后返回的 JWT。"""

    access_token: str
    token_type: str = "bearer"


class UserOut(BaseModel):
    """当前登录用户信息。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    role: str
