import re
from pathlib import Path

path = Path(r"D:\Apps\prompt-optimizer-dsh\packages\dsh-plugin\src\client.js")
raw = path.read_text(encoding="utf-8")
start = raw.index("const CSS = [")
end = raw.index("].join('\\n');", start)
css = raw[start:end]

for m in re.finditer(r"'((?:\.pm-|body)[^']{0,300})'", css):
    line = m.group(1)
    if "--pod-" in line:
        print("OUTSIDE-SCOPE USES TOKEN:", line[:200])
