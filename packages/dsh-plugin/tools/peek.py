from pathlib import Path

p = Path(r"D:\Apps\prompt-optimizer-dsh\packages\dsh-plugin\src\client.js")
lines = p.read_text(encoding="utf-8").splitlines()
for i in range(150, 158):
    print(i + 1, repr(lines[i]))
