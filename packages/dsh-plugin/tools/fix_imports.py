from pathlib import Path

p = Path(r"D:\Apps\prompt-optimizer-dsh\packages\dsh-plugin\src\host.js")
t = p.read_text(encoding="utf-8")
t = t.replace(
    "import { appendFileSync, promises as fs } from 'node:fs';",
    "import { appendFileSync, promises as fs, readFileSync, statSync } from 'node:fs';",
)
t = t.replace("fsSync.statSync(", "statSync(").replace("fsSync.readFileSync(", "readFileSync(")
p.write_text(t, encoding="utf-8")
print("import line:", t.splitlines()[2])
print("fsSync left:", t.count("fsSync"))
