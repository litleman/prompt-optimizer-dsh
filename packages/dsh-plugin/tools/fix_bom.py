from pathlib import Path

p = Path(r"D:\Apps\prompt-optimizer-dsh\packages\dsh-plugin\src\client.js")
raw = p.read_bytes()
bom = b"\xef\xbb\xbf"
print("bom count in body:", raw.count(bom))
clean = raw.replace(bom, b"")
text = clean.decode("utf-8")
print("still has U+FEFF:", "\ufeff" in text)
p.write_bytes(text.encode("utf-8"))
print("bytes after:", len(text.encode("utf-8")))
