from pathlib import Path

p = Path(r"D:\Apps\prompt-optimizer-dsh\packages\dsh-plugin\src\client.js")
lines = p.read_text(encoding="utf-8").splitlines()

hits = [(i + 1, ln) for i, ln in enumerate(lines) if "锘" in ln]
print("lines with mojibake marker:", [h[0] for h in hits])
for num, ln in hits:
    print(num, repr(ln[:160]))

# 用一条合法注释替换第 155 行（原 v6 段落的说明行被上一步写坏）
if 155 <= len(lines) and "锘" in lines[154]:
    lines[154] = "      /* ===== v6 版式收敛：页头对齐、状态行去胶囊、卡片等高、配色只做强调 ===== */"

p.write_text("\n".join(lines) + "\n", encoding="utf-8")
print("rewritten", len(lines), "lines")
