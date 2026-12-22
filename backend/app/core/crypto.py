from cryptography.fernet import Fernet

from app.core.config import settings


def _f() -> Fernet:
    if not settings.token_encryption_key:
        raise RuntimeError("TOKEN_ENCRYPTION_KEY is not set (generate with Fernet.generate_key())")
    return Fernet(settings.token_encryption_key.encode())


def encrypt(value: str) -> str:
    return _f().encrypt(value.encode()).decode()


def decrypt(value: str, max_age: int | None = None) -> str:
    return _f().decrypt(value.encode(), ttl=max_age).decode()
