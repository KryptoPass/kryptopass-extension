#!/usr/bin/env bash
# Puts the model that reads forms in public/zap and checks it before use.
# The networks come from `rules/export.py` of kryptopass-form-model and are
# published in a release of this repository, whose tag is below.
# Usage: tools/fetch-zap.sh [folder with trunk.onnx, forms.onnx and rules.onnx]
set -euo pipefail
from=${1:+$(realpath "$1")}
networks=https://github.com/KryptoPass/kryptopass-extension/releases/download/zap-1
cd "$(dirname "$0")/.."
revision=0ab38d45793577230569ad77e0e52fcdfb67b9dc
base=https://huggingface.co/ProCreations/Zap/resolve/$revision
target=public/zap
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsSL -A Mozilla/5.0 -o "$work/tokenizer.json" "$base/tokenizer.json"
for name in trunk forms rules; do
  if [[ -n "$from" ]]; then
    cp "$from/$name.onnx" "$work/"
  else
    curl -fsSL -A Mozilla/5.0 -o "$work/$name.onnx" "$networks/$name.onnx"
  fi
done
(cd "$work" && sha256sum --check --strict) < tools/zap.sha256
mkdir -p "$target"
cp "$work"/{trunk.onnx,forms.onnx,rules.onnx,tokenizer.json} "$target/"
cat > "$target/NOTICE.txt" <<'NOTICE'
trunk.onnx, forms.onnx, tokenizer.json: Zap, by ProCreations, cut in two. MIT License.
rules.onnx: trained by KryptoPass from the last layers of Zap. MIT License.
https://huggingface.co/ProCreations/Zap
ort.wasm: ONNX Runtime, Copyright (c) Microsoft Corporation. MIT License.
https://github.com/microsoft/onnxruntime

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the
Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN
AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
NOTICE
cp packages/zap/node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm "$target/ort.wasm"
