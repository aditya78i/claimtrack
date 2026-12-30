"""Generate local configuration once without modifying an existing file."""

import secrets
from pathlib import Path

root = Path(__file__).resolve().parents[1]
config = (root / ".env.example").read_text()
for key in ("POSTGRES_PASSWORD", "DEMO_PASSWORD"):
    config = config.replace(key + "=\n", key + "=" + secrets.token_hex(16) + "\n")
try:
    with (root / ".env").open("x", encoding="utf8") as out:
        out.write(config)
    print("Created .env. Read DEMO_PASSWORD there for your local demo.")
except FileExistsError:
    print("Keeping your existing .env.")
