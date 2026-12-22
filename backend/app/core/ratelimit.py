import time
from collections import defaultdict, deque

from fastapi import Depends, HTTPException

from app.core.security import CurrentUser, get_current_user

_hits: dict[str, deque] = defaultdict(deque)


def limit(name: str, max_calls: int, per_seconds: int):
    def dep(user: CurrentUser = Depends(get_current_user)) -> None:
        q, now = _hits[f"{name}:{user.id}"], time.time()
        while q and q[0] < now - per_seconds:
            q.popleft()
        if len(q) >= max_calls:
            raise HTTPException(429, "Too many requests. Please slow down.")
        q.append(now)
    return dep
