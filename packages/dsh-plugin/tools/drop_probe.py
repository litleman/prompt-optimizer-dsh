"""删掉 /probe-effort 这段调试路由（它是发布版里的隐患：会真的打三次模型）。"""
from pathlib import Path

p = Path(r"D:\Apps\prompt-optimizer-dsh\packages\dsh-plugin\src\host.js")
lines = p.read_text(encoding="utf-8").splitlines(keepends=True)

start = None
end = None
for idx, line in enumerate(lines):
    if "sub === '/probe-effort'" in line:
        # 往上找到注释行起点
        start = idx
        while start > 0 and ("//" in lines[start - 1] or lines[start - 1].strip() == ""):
            start -= 1
        break
assert start is not None, "probe-effort route not found"

for idx in range(start, len(lines)):
    if "send(response, 200, { ok: true, provider: selection.provider" in lines[idx]:
        # 该 return 语句结束（含分号）
        end = idx + 1
        break
assert end is not None, "end of probe block not found"

removed = "".join(lines[start:end])
assert "/probe-effort" in removed and "llm.stream" in removed, removed[:200]

out = "".join(lines[:start] + lines[end:])
p.write_text(out, encoding="utf-8")
print("removed lines:", end - start)
print("still has probe-effort:", "/probe-effort" in out)
print("still has inspect:", "/inspect" in out)
