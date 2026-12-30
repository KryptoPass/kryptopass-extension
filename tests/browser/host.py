#!/usr/bin/python3 -I
"""Stands in for the native host: writes down what it is told, accepts it and
gives an invented account. With a file `hold` beside the log, the next question
waits until it is cancelled or that file is gone. With a file `none`, nobody has
an account to fill."""
import json
import os
import re
import select
import struct
import sys

LOG = os.environ["KRYPTOPASS_TEST_LOG"]
HOLD = os.path.join(os.path.dirname(LOG), "hold")
ACCOUNT = {"username": "ana", "password": "inventada-123", "oneTimeCode": "123456"}
NONE = os.path.join(os.path.dirname(LOG), "none")
held = None
password = ""
operation = "create"
# Without a buffer, so that `select` sees everything that is left to read.
stdin = open(0, "rb", buffering=0)


def read(size):
    data = b""
    while len(data) < size and (part := stdin.read(size - len(data))):
        data += part
    return data


def made(message):
    """A password that follows the length the page asks for. KryptoPass changes
    it by itself only if it breaks a rule."""
    global password
    rules = message["page"]["rules"]
    longest = re.search(r"maxlength: (\d+)", rules)
    broken = longest and password and len(password) > int(longest[1])
    given = {}
    if message["type"] == "propose" or broken or message["reason"] in ("refused", "gesture"):
        count = 0 if message["type"] == "propose" else int(password[-1]) + 1
        size = int(longest[1]) if longest else 20
        password = f"{'nueva-inventada-xyzw'[:size - 1]}{count}"
        given = {"newPassword": password}
    elif message["reason"] == "emptied":
        given = {"newPassword": password}
    if given and message["user"]:
        given["username"] = ACCOUNT["username"]
    if given and message.get("operation", operation) == "change":
        given["password"] = ACCOUNT["password"]
    return given


def values(message):
    global operation
    if message["type"] in ("propose", "adjust"):
        operation = message.get("operation", operation)
        return send({"id": message["id"], "type": "values", "ticket": message.get("ticket", "vale"),
                     "values": made(message)})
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
    if message["type"] not in ("start", "continue", "propose", "adjust"):
        send({"id": message["id"], "type": "done"})
        if message["type"] == "cancel" and held:
            send({"id": held["id"], "type": "error", "error": "cancelled"})
            held = None
            if os.path.exists(HOLD):
                os.remove(HOLD)
    elif message["type"] == "start" and os.path.exists(NONE):
        send({"id": message["id"], "type": "error", "error": "cancelled"})
    elif os.path.exists(HOLD):
        held = message
    else:
        values(message)
