#!/usr/bin/python3 -I
"""Stands in for the native host: writes down what it is told, accepts it and
gives an invented account. With a file `hold` beside the log, the next question
waits until it is cancelled."""
import json
import os
import struct
import sys

LOG = os.environ["KRYPTOPASS_TEST_LOG"]
HOLD = os.path.join(os.path.dirname(LOG), "hold")
ACCOUNT = {"username": "ana", "password": "inventada-123", "oneTimeCode": "123456"}
held = None


def send(message):
    reply = json.dumps(message).encode()
    sys.stdout.buffer.write(struct.pack("=I", len(reply)) + reply)
    sys.stdout.buffer.flush()


while len(head := sys.stdin.buffer.read(4)) == 4:
    message = json.loads(sys.stdin.buffer.read(struct.unpack("=I", head)[0]))
    with open(LOG, "a", encoding="utf-8") as log:
        log.write(json.dumps(message) + "\n")
    if message["type"] not in ("start", "continue"):
        send({"id": message["id"], "type": "done"})
        if message["type"] == "cancel" and held:
            send({"id": held, "type": "error", "error": "cancelled"})
            held = None
    elif os.path.exists(HOLD):
        os.remove(HOLD)
        held = message["id"]
    else:
        send({"id": message["id"], "type": "values", "ticket": message.get("ticket", "vale"),
              "values": {field: ACCOUNT[field] for field in message["fields"]}})
