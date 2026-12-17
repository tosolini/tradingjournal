"""In-memory sliding-window rate limiter for authentication endpoints."""
from __future__ import annotations

import math
import threading
import time
from collections import defaultdict, deque

from fastapi import Request


class SlidingWindowRateLimiter:
    """Thread-safe sliding-window rate limiter keyed by client/account identifier."""

    def __init__(self, max_attempts: int = 10, window_seconds: int = 900) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check_and_record(
        self,
        key: str,
        *,
        max_attempts: int | None = None,
        window_seconds: int | None = None,
    ) -> tuple[bool, int]:
        """Record an attempt for `key` and return (allowed, retry_after_seconds)."""
        limit = max_attempts if max_attempts is not None else self.max_attempts
        window = window_seconds if window_seconds is not None else self.window_seconds
        now = time.monotonic()
        cutoff = now - window

        with self._lock:
            bucket = self._hits[key]
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                retry_after = max(1, math.ceil(bucket[0] + window - now))
                return False, retry_after
            bucket.append(now)
            return True, 0

    def reset(self) -> None:
        """Clear all recorded attempts (useful for test isolation)."""
        with self._lock:
            self._hits.clear()


def get_client_ip(request: Request) -> str:
    """Extract client IP address from request."""
    client = getattr(request, "client", None)
    if client and getattr(client, "host", None):
        return client.host
    return "unknown"


auth_rate_limiter = SlidingWindowRateLimiter()
