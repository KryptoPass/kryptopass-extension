#!/usr/bin/env python3
"""What a signed extension (.crx) says of itself: its id and its version.

Usage: extension_info.py FILE [id|version]. Without a field, prints the JSON that
KryptoPass reads to offer it in Settings.
"""

import base64
import hashlib
import json
import sys
import zipfile

path, *field = sys.argv[1:]
with zipfile.ZipFile(path) as package:
    manifest = json.loads(package.read("manifest.json"))
digest = hashlib.sha256(base64.b64decode(manifest["key"], validate=True)).hexdigest()[:32]
info = {
    "id": digest.translate(str.maketrans("0123456789abcdef", "abcdefghijklmnop")),
    "version": manifest["version"],
}
print(info[field[0]] if field else json.dumps(info))
