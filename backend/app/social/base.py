from dataclasses import dataclass
from typing import Protocol


class PublishError(Exception):
    """Definite failure: the platform rejected the request, safe to retry later."""


class UncertainPublish(Exception):
    """The request may have reached the platform (timeout etc). Do NOT blindly retry."""


@dataclass
class PostResult:
    external_id: str
    url: str


class SocialProvider(Protocol):
    name: str

    def publish(self, access_token: str, text: str, image_url: str | None) -> PostResult: ...
