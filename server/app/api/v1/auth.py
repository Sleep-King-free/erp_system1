"""登录鉴权接口与通用依赖。"""
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from jose import JWTError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import create_access_token, decode_access_token, verify_password
from app.db.session import get_db
from app.models import User
from app.schemas.auth import Token, UserOut

router = APIRouter(prefix="/api/v1", tags=["auth"])

# Swagger 文档页点 Authorize 时走 /api/v1/auth/login 换取 token
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")


@router.post("/auth/login", response_model=Token)
def login(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    """账号密码登录，返回 JWT（账号见 seed_data：admin/admin123、sales1/123456）。"""
    user = db.scalar(select(User).where(User.username == form.username))
    if user is None or not verify_password(form.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="用户名或密码错误"
        )
    return Token(access_token=create_access_token(user.id, user.role))


def get_current_user(
    token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)
) -> User:
    """解析 Token，返回当前登录用户；无效或过期返回 401。"""
    cred_exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="登录状态无效或已过期",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        user_id = decode_access_token(token).get("sub")
        if user_id is None:
            raise cred_exc
    except JWTError:
        raise cred_exc
    user = db.get(User, int(user_id))
    if user is None:
        raise cred_exc
    return user


def get_current_admin(user: User = Depends(get_current_user)) -> User:
    """角色校验：仅 ADMIN 可通过，否则 403。"""
    if user.role != "ADMIN":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="仅管理员可执行该操作"
        )
    return user


@router.get("/auth/me", response_model=UserOut)
def read_me(user: User = Depends(get_current_user)):
    """获取当前登录用户信息（用于验证 token 是否有效）。"""
    return user
