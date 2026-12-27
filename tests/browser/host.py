#!/usr/bin/python3 -I
"""Stands in for the native host: writes down what it is told, accepts it and
gives an invented account. With a file `hold` beside the log, the next question
waits until it is cancelled or that file is gone."""
import json
import os
import select
import struct
import sys

LOG = os.environ["KRYPTOPASS_TEST_LOG"]
HOLD = os.path.join(os.path.dirname(LOG), "hold")
ACCOUNT = {"username": "ana", "password": "inventada-123", "oneTimeCode": "123456"}
held = None
# Without a buffer, so that `select` sees everything that is left to read.
stdin = open(0, "rb", buffering=0)


def read(size):
    data = b""
    while len(data) < size and (part := stdin.read(size - len(data))):
        data += part
    return data


def values(message):
    send({"id": message["id"], "type": "values", "ticket": message.get("ticket", "vale"),
          "values": {field: ACCOUNT[field] for field in message["fields"]}})


def send(message):
    reply = json.dumps(message).encode()
    sys.stdout.buffer.write(struct.pack("=I", len(reply)) + reply)
    sys.stdout.buffer.flush()


while True:
    if held and not select.select([stdin], [], [], 0.05)[0]:
        if not os.path.exists(HOLD):
            values(held)
            held = None
        continue
    if len(head := read(4)) != 4:
        break
    message = json.loads(read(struct.unpack("=I", head)[0]))
    with open(LOG, "a", encoding="utf-8") as log:
        log.write(json.dumps(message) + "\n")
    if message["type"] not in ("start", "continue"):
        send({"id": message["id"], "type": "done"})
        if message["type"] == "cancel" and held:
            send({"id": held["id"], "type": "error", "error": "cancelled"})
            held = None
            if os.path.exists(HOLD):
                os.remove(HOLD)
    elif os.path.exists(HOLD):
        held = message
    else:
        values(message)
