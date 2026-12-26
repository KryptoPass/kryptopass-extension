#!/usr/bin/python3 -I
"""Stands in for the native host: writes down what it is told and accepts it."""
import json
import os
import struct
import sys

while len(head := sys.stdin.buffer.read(4)) == 4:
    message = json.loads(sys.stdin.buffer.read(struct.unpack("=I", head)[0]))
    with open(os.environ["KRYPTOPASS_TEST_LOG"], "a", encoding="utf-8") as log:
        log.write(json.dumps(message) + "\n")
    reply = json.dumps({"id": message["id"], "type": "done"}).encode()
    sys.stdout.buffer.write(struct.pack("=I", len(reply)) + reply)
    sys.stdout.buffer.flush()
