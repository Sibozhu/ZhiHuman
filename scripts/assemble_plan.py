#!/usr/bin/env python3
"""Write into a model manifest how the browser files are made from the published checkpoint.

    python scripts/assemble_plan.py <model.safetensors> <graph.onnx> <files dir> <model_manifest.json>

<files dir> holds token_embeddings_fp16.bin and weights_fp16.bin as scripts/build_web_model.py wrote them.
Every tensor in those two files is found in the checkpoint: as it is, transposed, or widened from float16 to
float32. The steps go into the manifest's "assemble" (see src/assemble.js); with them the extension downloads
model.safetensors from the model's own repository and makes the two files itself, so nothing converted has to be
published. The plan is carried out here once and the results are compared with the files, byte for byte.
"""
import base64, hashlib, json, struct, sys
from pathlib import Path

import numpy as np
import onnx

ckpt_path, graph_path, files, manifest_path = map(Path, sys.argv[1:5])
with open(ckpt_path, "rb") as f:
    n = struct.unpack("<Q", f.read(8))[0]
    header = json.loads(f.read(n))
base = 8 + n
raw = np.memmap(ckpt_path, dtype=np.uint8, mode="r")
tensors = {}
for name, t in header.items():
    if name == "__metadata__":
        continue
    if t["dtype"] != "F16":
        sys.exit(f"{name} is {t['dtype']}: only float16 checkpoints are handled")
    a, b = t["data_offsets"]
    tensors[name] = (base + a, np.frombuffer(raw[base + a:base + b], dtype=np.uint16).reshape(t["shape"]))

def find(blob, dtype, dims):
    """The step that makes these bytes from the checkpoint."""
    if dtype == np.float16:
        want = np.frombuffer(blob, dtype=np.uint16).reshape(dims)
        for off, t in tensors.values():
            if t.shape == want.shape and np.array_equal(t, want):
                return ["copy", off, len(blob)]
        if want.ndim == 2:
            for off, t in tensors.values():
                if t.shape == want.shape[::-1] and np.array_equal(t.T, want):
                    return ["t", off, t.shape[0], t.shape[1]]
    if dtype == np.float32:
        want = np.frombuffer(blob, dtype=np.float32).reshape(dims)
        for off, t in tensors.values():
            if t.shape == want.shape and np.array_equal(t.view(np.float16).astype(np.float32).view(np.uint32), want.view(np.uint32)):
                return ["f32", off, int(want.size)]
    if len(blob) > 65536:
        sys.exit(f"a tensor of {len(blob)} bytes ({dims}) is not in the checkpoint")
    return ["lit", base64.b64encode(blob).decode()]

weights = np.memmap(files / "weights_fp16.bin", dtype=np.uint8, mode="r")
graph = onnx.load(str(graph_path), load_external_data=False)
parts = []
for t in graph.graph.initializer:
    if t.data_location != onnx.TensorProto.EXTERNAL:
        continue
    e = {x.key: x.value for x in t.external_data}
    parts.append((int(e.get("offset", 0)), int(e["length"]), onnx.helper.tensor_dtype_to_np_dtype(t.data_type), tuple(t.dims)))
parts.sort()
steps, at = [], 0
for off, length, dtype, dims in parts:
    if off < at:
        sys.exit("tensors overlap in the weights file")
    if off > at:  # padding between tensors
        steps.append(["lit", base64.b64encode(bytes(weights[at:off])).decode()])
    steps.append(find(bytes(weights[off:off + length]), dtype, dims))
    at = off + length
if at < weights.size:
    steps.append(["lit", base64.b64encode(bytes(weights[at:])).decode()])

emb = np.memmap(files / "token_embeddings_fp16.bin", dtype=np.uint8, mode="r")
emb_step = next((["copy", off, int(emb.size)] for off, t in tensors.values() if t.nbytes == emb.size and np.array_equal(t.reshape(-1).view(np.uint8), emb)), None)
if not emb_step:
    sys.exit("the embedding table is not in the checkpoint as it is")
outputs = {"token_embeddings_fp16.bin": [emb_step], "weights_fp16.bin": steps}

def run(step):
    op = step[0]
    if op == "lit":
        return base64.b64decode(step[1])
    if op == "copy":
        return bytes(raw[step[1]:step[1] + step[2]])
    if op == "t":
        return np.frombuffer(raw[step[1]:step[1] + step[2] * step[3] * 2], dtype=np.uint16).reshape(step[2], step[3]).T.tobytes()
    return np.frombuffer(raw[step[1]:step[1] + step[2] * 2], dtype=np.float16).astype(np.float32).tobytes()

def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 22), b""):
            digest.update(chunk)
    return digest.hexdigest()

manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
listed = {f["path"]: f for f in manifest["files"]}
for name, plan in outputs.items():
    digest, size = hashlib.sha256(), 0
    for step in plan:
        out = run(step); digest.update(out); size += len(out)
    if digest.hexdigest() != listed[name]["sha256"] or size != listed[name]["size"]:
        sys.exit(f"{name}: the plan does not reproduce the file")
manifest["assemble"] = {"source": {"path": ckpt_path.name, "size": ckpt_path.stat().st_size, "sha256": sha256(ckpt_path)}, "outputs": outputs}
manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=1).replace("\n    ", " ").replace("\n   ]", " ]") + "\n", encoding="utf-8")
kinds = {}
for s in steps:
    kinds[s[0]] = kinds.get(s[0], 0) + 1
print(f"{len(steps)} steps for the weights {kinds}; both files reproduced from {ckpt_path.name}")
