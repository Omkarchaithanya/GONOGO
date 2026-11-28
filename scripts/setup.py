"""Create local service configuration without overwriting existing secrets."""

from pathlib import Path

root = Path(__file__).resolve().parent.parent
target = root / ".env"
if target.exists():
    print(".env already exists; left unchanged.")
else:
    target.write_text((root / ".env.example").read_text(encoding="utf-8"), encoding="utf-8")
    print("Created .env. Add Flagsmith and Gemini or OpenAI keys, then restart.")
print("No login is needed. Keep .env private; live actions require configured services.")
