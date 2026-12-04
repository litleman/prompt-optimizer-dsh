"""把插件 CSS 从宿主 token（--dsw-alias-*）改成自带主题 token（--pod-*）。

原因：宿主在深色模式下把 label 系 token 设成浅色，插件即使把底色刷成白，文字仍继承浅色 →
浅色外观下"白底白字"。自带 token 与宿主外观彻底解耦。
"""
import re
from pathlib import Path

path = Path(r"D:\Apps\prompt-optimizer-dsh\packages\dsh-plugin\src\client.js")
raw = path.read_text(encoding="utf-8")

start = raw.index("const CSS = [")
end = raw.index("].join('\\n');", start)
css = raw[start:end]

mapping = {
    "--dsw-alias-bg-base": "--pod-bg",
    "--dsw-alias-bg-layer-1": "--pod-layer1",
    "--dsw-alias-bg-layer-2": "--pod-layer2",
    "--dsw-alias-label-primary": "--pod-fg",
    "--dsw-alias-label-secondary": "--pod-fg2",
    "--dsw-alias-label-tertiary": "--pod-fg3",
    "--dsw-alias-border-l1": "--pod-line1",
    "--dsw-alias-border-l2": "--pod-line2",
    "--dsw-alias-border-l3": "--pod-line3",
    "--dsw-alias-interactive-bg-hover": "--pod-hover",
    "--dsw-alias-card-fill-hover": "--pod-card-hover",
    "--dsw-alias-card-fill": "--pod-card",
}
# 先替换更长的键，避免 --card-fill 与 --card-fill-hover 互相截断
for old in sorted(mapping, key=len, reverse=True):
    css = css.replace(old, mapping[old])

LIGHT = (
    "--pod-bg:#ffffff;--pod-surface:#ffffff;--pod-layer1:#fbfbf9;--pod-layer2:#f4f4ef;"
    "--pod-card:#ffffff;--pod-card-hover:#f7f7f2;--pod-hover:#efefe9;"
    "--pod-fg:#1b1c1e;--pod-fg2:#55575f;--pod-fg3:#6f717a;"
    "--pod-line1:#e8e8e2;--pod-line2:#dedeD7;--pod-line3:#cfd0c8;"
)
DARK = (
    "--pod-bg:#17181c;--pod-surface:#17181c;--pod-layer1:#1d1e23;--pod-layer2:#26272d;"
    "--pod-card:#1d1e23;--pod-card-hover:#23242b;--pod-hover:#24252c;"
    "--pod-fg:#ececf1;--pod-fg2:#a6a8b2;--pod-fg3:#8b8d97;"
    "--pod-line1:#2b2c33;--pod-line2:#35363e;--pod-line3:#4a4b55;"
).replace("--pod-line2:h", "--pod-line2:h")

light_block = '.pod-root[data-pod-theme="light"]{'
dark_block = '.pod-root[data-pod-theme="dark"]{'

i = css.find(light_block)
assert i > 0, "light block missing"
css = css[: i + len(light_block)] + LIGHT + css[i + len(light_block):]

i = css.find(dark_block)
assert i > 0, "dark block missing"
css = css[: i + len(dark_block)] + DARK + css[i + len(dark_block):]

leftovers = sorted(set(re.findall(r"--dsw-alias-[a-z0-9-]+", css)))
out = raw[:start] + css + raw[end:]
path.write_text(out, encoding="utf-8")
print("rewritten, css bytes:", len(css.encode("utf-8")))
print("leftover host tokens in css:", leftovers)
print("pod tokens defined:", len(set(re.findall(r"--pod-[a-z0-9-]+", css))))
