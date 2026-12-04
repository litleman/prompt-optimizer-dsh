from pathlib import Path

p = Path(r"D:\Apps\prompt-optimizer-dsh\packages\dsh-plugin\src\client.js")
t = p.read_text(encoding="utf-8")

root_rule = (
    "        ':root{--pod-bg:#17181c;--pod-surface:#17181c;--pod-layer1:#1d1e23;"
    "--pod-layer2:#26272d;--pod-card:#1d1e23;--pod-card-hover:#23242b;--pod-hover:#24252c;"
    "--pod-fg:#ececf1;--pod-fg2:#a6a8b2;--pod-fg3:#8b8d97;--pod-line1:#2b2c33;"
    "--pod-line2:#35363e;--pod-line3:#4a4b55;--pod-accent:#5eead4;--pod-accent-soft:#133c37;"
    "--pod-accent-line:#2b6f66}',\n"
)
anchor = "        '.pm-menu{position:fixed"
assert anchor in t
if "':root{--pod-bg:" not in t:
    t = t.replace(anchor, root_rule + anchor, 1)
    p.write_text(t, encoding="utf-8")
    print("root defaults inserted")
else:
    print("root defaults already present")
