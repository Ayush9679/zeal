import os
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import psycopg
from psycopg.rows import dict_row


def _psycopg_url(url: str) -> str:
    """Remove Prisma's schema-only URI option before handing the URL to psycopg."""
    parts = urlsplit(url)
    query = [(key, value) for key, value in parse_qsl(parts.query, keep_blank_values=True) if key.lower() != "schema"]
    return urlunsplit(parts._replace(query=urlencode(query)))


def connect():
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise RuntimeError("DATABASE_URL is required by the ZEAL email worker")
    return psycopg.connect(_psycopg_url(url), row_factory=dict_row, application_name="zeal-email-worker")
