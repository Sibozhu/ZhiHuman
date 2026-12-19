"""Turn a published three-head Laya checkpoint into what the extension runs.

    python3 scripts/build_web_model.py <checkpoint dir> <output dir> [--hf <base url>] [--ms <base url>]

The checkpoint directory is a download of the model repository (model.safetensors, model_config.json,
thresholds.json, tokenizer/, the naming_llm_chinese package and predict.py). It needs torch, onnx, onnxruntime,
numpy and the checkpoint's own requirements.

Written to the output directory:
  package/   what goes into models_ms/: encoder_graph.onnx (weights external), inference_config.json,
             self_check.json, model_manifest.json. Run scripts/fp16_graph.py afterwards for encoder_graph_fp16.onnx.
  files/     what the browser downloads, to publish as they are: token_embeddings_fp16.bin, weights_fp16.bin,
             tokenizer/. model_manifest.json lists them with size and SHA-256.
  vectors.json   reference inputs and outputs of the PyTorch model, for test/model_vectors.mjs.

The graph takes embeddings, not token ids: the extension looks the embeddings up itself, so the 393 MB table
stays out of the ONNX session. Every text is checked against predict.py, the checkpoint's own entry point,
and the float16 files are checked against the float32 model on the same texts.
"""
import argparse, hashlib, json, shutil, sys
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnx import TensorProto, helper, numpy_helper

parser = argparse.ArgumentParser()
parser.add_argument("checkpoint", type=Path)
parser.add_argument("out", type=Path)
parser.add_argument("--hf", help="Hugging Face base URL of the published files, ending in /")
parser.add_argument("--ms", help="ModelScope base URL of the published files, ending in /")
parser.add_argument("--texts", type=Path, help="JSON list of [text_type, text] to add to the reference vectors")
parser.add_argument("--strong", type=float, default=0.8)
parser.add_argument("--name", help="the model's name as the extension shows it; the checkpoint directory's name when left out")
args = parser.parse_args()
ROOT = args.checkpoint.resolve()
NAME = args.name or ROOT.name
sys.path.insert(0, str(ROOT))
from naming_llm_chinese.inputs import build_model_inputs  # noqa: E402
from naming_llm_chinese.multilingual_model import ThreeHeadClassifier  # noqa: E402
from predict import ThreeHeadDetector  # noqa: E402

PKG, FILES = args.out / "package", args.out / "files"
for d in (PKG, FILES / "tokenizer"):
    d.mkdir(parents=True, exist_ok=True)

thresholds = json.loads((ROOT / "thresholds.json").read_text(encoding="utf-8"))
config = json.loads((ROOT / "model_config.json").read_text(encoding="utf-8"))
MAX_LENGTH = int(config["max_length"])
# UT-42's document score includes a Chinese-only residual, not just the
# underlying binary head. Keep the official predictor as an independent reference.
wrapped = config.get("metadata", {}).get("requires_language_wrapper", False)
if wrapped:
    detector = ThreeHeadDetector.from_pretrained(ROOT, device="cpu", compute_dtype="float32")
    reference_model, tokenizer = detector.model, detector.tokenizer
    model = reference_model.base
    if set(reference_model.heads) != {"domain", "residual", "generator"}:
        raise ValueError("unsupported auxiliary branches")
    if hashlib.sha256((ROOT / "auxiliary.safetensors").read_bytes()).hexdigest() != config["metadata"]["auxiliary_sha256"]:
        raise ValueError("incorrect auxiliary checkpoint")
else:
    model = reference_model = ThreeHeadClassifier.from_checkpoint(ROOT).float().eval()
    tokenizer = ThreeHeadClassifier.load_tokenizer(ROOT)
    detector = ThreeHeadDetector(model, tokenizer, config, thresholds, "cpu")
# One prefix per kind of text; a checkpoint without the map has a single prefix for everything.
PREFIXES = config.get("prefix_map") or {"zh": config.get("prefix", "")}
state = {k: v.detach().numpy() for k, v in model.state_dict().items()}
EMB = "encoder.embeddings.tok_embeddings.weight"
embeddings = state[EMB]
HIDDEN = embeddings.shape[1]


class Graph(torch.nn.Module):
    """The model from embeddings on: encoder, masked mean pooling, the three heads."""

    def __init__(self, m):
        super().__init__()
        self.m = m

        if wrapped:
            # These small heads are embedded in the graph. The generator
            # classifier has no effect on any of the three detector outputs.
            self.domain = reference_model.heads["domain"]
            self.residual = reference_model.heads["residual"]

    def forward(self, inputs_embeds, attention_mask, pooling_mask, is_chinese=None):
        m = self.m
        taps = []
        def capture(layer, args, out):
            taps.append(out[0] if isinstance(out, tuple) else out)
        hooks = [m.encoder.layers[i - 1].register_forward_hook(capture) for i in reference_model.taps] if wrapped else []
        try:
            hidden = m.encoder(inputs_embeds=inputs_embeds, attention_mask=attention_mask).last_hidden_state.float()
        finally:
            for hook in hooks:
                hook.remove()
        body = (pooling_mask * attention_mask).to(hidden.dtype)
        mask = body.unsqueeze(-1)
        pooled = (hidden * mask).sum(1) / mask.sum(1)
        mask = body.unsqueeze(1)
        value = hidden.transpose(1, 2) * mask
        for layer in m.segmentation_convs:
            if isinstance(layer, torch.nn.Dropout):
                continue
            value = layer(value)
            if isinstance(layer, torch.nn.Conv1d):
                value = value * mask
        segmentation = m.segmentation_output(value).squeeze(1) * body
        logits = m.binary_head(pooled)
        if wrapped:
            features = torch.cat([
                torch.nn.functional.layer_norm((x.float() * body.unsqueeze(-1)).sum(1) / body.sum(1, keepdim=True), (HIDDEN,))
                for x in taps
            ], dim=-1)
            probabilities = self.domain(features).softmax(dim=1)
            offsets = 2.0 * torch.tanh(self.residual(features) * 0.5)
            delta = (probabilities * offsets).sum(dim=1) * is_chinese
            logits = logits + torch.stack([torch.zeros_like(delta), delta], dim=1)
        return logits, segmentation, m.proportion_head(pooled).squeeze(-1)


def features(text, text_type):
    f = build_model_inputs(text, tokenizer, prefix=PREFIXES[text_type], max_length=MAX_LENGTH)
    if f.truncated:
        raise ValueError("a reference text is longer than the model's window")
    return f


EXAMPLE = "周六上午，我去社区图书馆帮忙整理一批刚到的书。门口的推车有一个轮子总往左偏，我们只好每次少搬一摞。到了二楼，我先把能直接归架的书挑出来，再和同伴逐本核对书脊上的标签。有几本诗集被贴上了同一个编号，查了登记表才知道是录入时把最后两位数字抄反了。\n临近中午，一位读者问哪里有关于种花的入门书。我没有只指向园艺的书架，而是带她去看两本图多的手册。她翻了几页，说自家阳台只有半天日照，最后借走的是讲耐阴植物的那一本。帮她办好借阅，我才想起楼下还停着那辆歪轮子的推车。"
f = features(EXAMPLE, "zh")
ids = np.array([f.input_ids])
example = (torch.from_numpy(embeddings[ids]), torch.ones(1, ids.shape[1], dtype=torch.long), torch.tensor([f.pooling_mask]))
names = ["binary_logits", "segmentation_logits", "proportion_logits"]
dynamic = {k: {0: "b", 1: "s"} for k in ("inputs_embeds", "attention_mask", "pooling_mask", "segmentation_logits")}
inputs = ["inputs_embeds", "attention_mask", "pooling_mask"]
if wrapped:
    inputs.append("is_chinese")
    dynamic["is_chinese"] = {0: "b"}
    example += (torch.ones(1, dtype=torch.float32),)
tmp = args.out / "export.onnx"
torch.onnx.export(Graph(model).eval(), example, str(tmp), input_names=inputs,
                  output_names=names, dynamic_axes=dynamic, opset_version=17, dynamo=False)

# Every large weight in the graph must be a tensor of the checkpoint, as it is or transposed. It moves to the
# external file as float16, with a Cast back to float32 in front of the node that reads it.
by_hash = {}
for key, value in state.items():
    if key == EMB or value.dtype != np.float32 or value.size < 1024:
        continue
    by_hash[hashlib.sha1(np.ascontiguousarray(value).tobytes()).hexdigest()] = (key, False)
    if value.ndim == 2:
        by_hash.setdefault(hashlib.sha1(np.ascontiguousarray(value.T).tobytes()).hexdigest(), (key, True))
graph = onnx.load(str(tmp))
casts, blob, inline, external = [], bytearray(), 0, 0
for init in graph.graph.initializer:
    if init.data_type != TensorProto.FLOAT or np.prod(init.dims) < 1024:
        continue
    array = numpy_helper.to_array(init)
    hit = by_hash.get(hashlib.sha1(np.ascontiguousarray(array).tobytes()).hexdigest())
    half = array.astype(np.float16)
    if not np.isfinite(half).all():
        raise ValueError(f"{init.name} does not fit float16")
    name = init.name
    if hit is None:
        # Not a tensor of the checkpoint (a table the exporter computed): it stays inside the graph file.
        inline += half.nbytes
        init.CopyFrom(numpy_helper.from_array(half, name + "__f16"))
    else:
        tensor = TensorProto(name=name + "__f16", data_type=TensorProto.FLOAT16, dims=array.shape, data_location=TensorProto.EXTERNAL)
        for k, v in (("location", "weights_fp16.bin"), ("offset", len(blob)), ("length", half.nbytes)):
            entry = tensor.external_data.add()
            entry.key, entry.value = k, str(v)
        blob += half.tobytes()
        external += 1
        init.CopyFrom(tensor)
    casts.append(helper.make_node("Cast", [name + "__f16"], [name], to=TensorProto.FLOAT, name="cast_" + name))
for index, node in enumerate(casts):
    graph.graph.node.insert(index, node)
# The small learned vectors the exporter kept as float32 (norm weights, biases) move to the same file, unchanged.
for init in graph.graph.initializer:
    if init.data_location == TensorProto.EXTERNAL or not init.name.startswith("m."):
        continue
    vector = numpy_helper.to_array(init)
    source = state[init.name.removeprefix("m.")]
    if init.data_type != TensorProto.FLOAT or source.shape != vector.shape or source.tobytes() != vector.tobytes():
        raise ValueError(f"{init.name} does not match the checkpoint")
    tensor = TensorProto(name=init.name, data_type=TensorProto.FLOAT, dims=vector.shape, data_location=TensorProto.EXTERNAL)
    for k, v in (("location", "weights_fp16.bin"), ("offset", len(blob)), ("length", vector.nbytes)):
        entry = tensor.external_data.add()
        entry.key, entry.value = k, str(v)
    blob += vector.tobytes()
    external += 1
    init.CopyFrom(tensor)
onnx.save(graph, str(PKG / "encoder_graph.onnx"))
tmp.unlink()
(FILES / "weights_fp16.bin").write_bytes(blob)
half_embeddings = embeddings.astype(np.float16)
half_embeddings.tofile(FILES / "token_embeddings_fp16.bin")
for name in ("tokenizer.json", "tokenizer_config.json"):
    shutil.copyfile(ROOT / "tokenizer" / name, FILES / "tokenizer" / name)
# The session reads the external file from the graph's own directory: check with a copy of the graph next to it.
beside = FILES / "encoder_graph.onnx"
shutil.copyfile(PKG / "encoder_graph.onnx", beside)
print(f"graph {(PKG / 'encoder_graph.onnx').stat().st_size} bytes; external {len(blob)} bytes in {external} tensors; computed tables inline {inline} bytes")


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 22), b""):
            digest.update(block)
    return digest.hexdigest()


listed = ["token_embeddings_fp16.bin", "weights_fp16.bin", "tokenizer/tokenizer.json", "tokenizer/tokenizer_config.json"]
files = [{"path": p, "size": (FILES / p).stat().st_size, "sha256": sha256(FILES / p)} for p in listed]
sources = [s for s in ({"id": "hf", "name": "Hugging Face", "base": args.hf}, {"id": "ms", "name": "魔搭 ModelScope", "base": args.ms}) if s["base"]]
metadata = config.get("metadata", {})
release = metadata.get("release", {})
# 0.8 uses a version string, with the checkpoint and task alongside it.
if isinstance(release, str):
    release = metadata
manifest = {"version": 2, "model": NAME, "files": files, "sources": sources,
            "embeddings": {"rows": int(embeddings.shape[0]), "dim": int(HIDDEN), "bytes": files[0]["size"], "sha256": files[0]["sha256"]},
            "weights": {"bytes": files[1]["size"], "sha256": files[1]["sha256"]},
            "source": {"checkpoint": release.get("checkpoint"), "task": release.get("task"), "sha256": sha256(ROOT / "model.safetensors")}}
if wrapped:
    manifest["source"]["auxiliary_sha256"] = sha256(ROOT / "auxiliary.safetensors")
(PKG / "model_manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
(FILES / "SHA256SUMS").write_text("".join(f"{f['sha256']}  {f['path']}\n" for f in files), encoding="utf-8")
inference = {"kind": "laya3", "name": NAME, "prefix": config.get("prefix", ""), "prefixes": PREFIXES, "max_length": MAX_LENGTH,
             "graph_fp16": "encoder_graph_fp16.onnx", "ai_threshold": thresholds["head1_ai"], "model_ai_threshold": thresholds["head1_ai"],
             "token_threshold": thresholds["token_segmentation"], "strong_threshold": args.strong}
if wrapped:
    inference["chinese_marker_id"] = reference_model.zh_id
    assert thresholds["document_modes"]["default"] == inference["ai_threshold"]
(PKG / "inference_config.json").write_text(json.dumps(inference, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

# Reference vectors. A text is given as the extension sends it: paragraphs joined by single line breaks.
texts = [("zh", EXAMPLE),
         ("zh", "综上所述，提升社区图书馆的使用体验可以从以下三个方面入手。首先，优化空间导览，使读者能够快速找到所需资源；其次，完善数字化检索系统，提高借阅效率；最后，定期举办主题活动，增强读者的参与感与归属感。通过以上措施，图书馆不仅能够更好地满足读者的多样化需求，还能进一步发挥其在社区文化建设中的重要作用。"),
         ("zh" if wrapped else "zh_subtitle", "大家好 今天我们来聊一聊 为什么周末的图书馆 总是比平时更安静 其实原因很简单 很多人以为周末人会更多 但实际上 来的人都是真的想看书的 所以反而没有人说话 我上周六去的时候 整个二楼只有翻书的声音"),
         ("en", "Anomaly detection is an important problem that has been well-studied within diverse research areas and application domains. The aim of this survey is two-fold, firstly we present a structured and comprehensive overview of research methods in deep learning-based anomaly detection. Furthermore, we review the adoption of these methods for anomaly across various application domains and assess their effectiveness."),
         ("en", "I walked home along the river last night, and the wind was so strong that my umbrella turned inside out twice. By the time I reached the bridge I had given up on it. A man selling roasted chestnuts laughed and said the same thing had happened to him an hour before."),
         ("en", "in summary, the proposed framework offers a robust, scalable, and efficient solution. It leverages state-of-the-art techniques to deliver significant improvements across a wide range of benchmarks, while remaining easy to deploy.")]
if args.texts:
    texts += [tuple(row) for row in json.loads(args.texts.read_text(encoding="utf-8"))]
session = ort.InferenceSession(str(beside), providers=["CPUExecutionProvider"])
TOKEN = thresholds["token_segmentation"]
vectors, worst, flips, total = [], [0.0, 0.0, 0.0], 0, 0
for text_type, text in texts:
    f = features(text, text_type)
    n = len(f.input_ids)
    pool = list(f.pooling_mask)
    # Body tokens are one run that ends before <eos>. A token that straddles the end of the prefix is left out of it.
    head = pool.index(1)
    if pool != [0] * head + [1] * (n - 1 - head) + [0]:
        raise ValueError(f"the pooling mask is not one run of body tokens: {text[:20]!r}")
    ids_t, attention, pooling = torch.tensor([f.input_ids]), torch.ones(1, n, dtype=torch.long), torch.tensor([pool])
    with torch.inference_mode():
        out = reference_model(input_ids=ids_t, attention_mask=attention, pooling_mask=pooling)
    seg = out.segmentation_logits[0, head:n - 1]
    vector = {"text_type": text_type, "text": text, "input_ids": list(f.input_ids), "head": head,
              "binary_logits": out.binary_logits[0].tolist(), "segmentation_logits": [round(x, 5) for x in seg.tolist()],
              "proportion_logit": float(out.proportion_logits[0]), "p_ai": float(out.binary_logits.softmax(-1)[0, 1]),
              "proportion": float(out.proportion_logits[0].sigmoid()), "token_offsets": [list(x) for x in f.offset_mapping[head:n - 1]]}
    # The checkpoint's own entry point must give the same numbers.
    published = detector.predict(text, language=text_type) if wrapped else detector.predict(text, text_type=text_type)
    if abs(published["probability_ai"] - vector["p_ai"]) > 1e-5 or abs(published["ai_proportion"] - vector["proportion"]) > 1e-5:
        raise ValueError(f"predict.py disagrees on {text[:20]!r}")
    reference = seg.sigmoid().numpy()
    b, s, p = session.run(None, {"inputs_embeds": half_embeddings[list(f.input_ids)].astype(np.float32)[None],
                                 "attention_mask": attention.numpy(), "pooling_mask": pooling.numpy(),
                                 **({"is_chinese": np.array([text_type == "zh"], dtype=np.float32)} if wrapped else {})})
    probabilities = 1 / (1 + np.exp(-s[0, head:n - 1]))
    deltas = [np.abs(b[0] - out.binary_logits[0].numpy()).max(), np.abs(probabilities - reference).max(), abs(p[0] - vector["proportion_logit"])]
    worst = [max(a, float(x)) for a, x in zip(worst, deltas)]
    flips += int(((probabilities >= TOKEN) != (reference >= TOKEN)).sum())
    total += n - 1 - head
    vectors.append(vector)
    print(f"{text_type:12s} {n:5d} tok  p_ai {vector['p_ai']:.4f}  proportion {vector['proportion']:.3f}  tokens over threshold {(reference >= TOKEN).mean():.3f}  {text[:24]!r}")
print(f"float16 files against the float32 model, worst [document logit, token probability, proportion logit]: {worst}; token flips {flips} of {total}")
if max(worst) > 0.02:
    raise SystemExit("the float16 files moved the outputs by more than 0.02")
(args.out / "vectors.json").write_text(json.dumps(vectors, ensure_ascii=False), encoding="utf-8")
check = vectors[0]
(PKG / "self_check.json").write_text(json.dumps({"text": check["text"], "text_type": check["text_type"], "token_count": len(check["input_ids"]),
    "prefix_token_ids": check["input_ids"][1:check["head"]], "binary_logits": check["binary_logits"], "segmentation_logits": check["segmentation_logits"],
    "proportion_logit": check["proportion_logit"], "tolerance": 0.1}, ensure_ascii=False) + "\n", encoding="utf-8")
del session
beside.unlink()
for d in (PKG, FILES):
    for path in sorted(p for p in d.rglob("*") if p.is_file()):
        print(f"{path.relative_to(args.out)}  {path.stat().st_size / 1e6:.2f} MB")
