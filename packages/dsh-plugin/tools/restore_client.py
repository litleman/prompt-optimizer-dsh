from pathlib import Path
import re

dist = Path(r"D:\Apps\prompt-optimizer-dsh\packages\dsh-plugin\dist\client.js")
src = Path(r"D:\Apps\prompt-optimizer-dsh\packages\dsh-plugin\src\client.js")

text = dist.read_text(encoding="utf-8")
ids = set(re.findall(r"\b[0-9a-f]{12}\b", text))
print("build ids found:", ids)
for bid in ids:
    text = text.replace(bid, "__BUILD_ID__")
print("placeholder present:", "__BUILD_ID__" in text)
print("has chinese label:", "提示词优化" in text)
src.write_text(text, encoding="utf-8")
print("restored src bytes:", len(text.encode("utf-8")))
