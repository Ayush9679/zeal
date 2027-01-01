import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
os.environ.setdefault("EMAIL_ENABLED", "true")
os.environ.setdefault("BREVO_ENABLED", "true")
os.environ.setdefault("ZEAL_EMAIL_FROM", "ZEAL <no-reply@example.test>")
