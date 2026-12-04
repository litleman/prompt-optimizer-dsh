import re
from pathlib import Path

p = Path(r"D:\Apps\prompt-optimizer-dsh\packages\dsh-plugin\src\client.js")
raw = p.read_text(encoding="utf-8")

for m in re.finditer(r"--dsw-alias-label-primary:\s*([^;\\']+)", raw):
    start = max(0, m.start() - 90)
    print("CTX:", raw[start:m.end()].replace("\n", "\\n")[-120:])

print("---- .pod-root plain rules ----")
for m in re.finditer(r"'\.pod-root(?:\[[^\]]*\])?\{[^']{0,220}'", raw):
    text = m.group(0)
    if "label" in text or "surface" in text or "bg-base" in text:
        print(text[:220].replace("\n", "\\n"))
