"""Offline CPU comparison for the shipped Laya graph. Run with a directory of assembled files.
Requires numpy, onnx, onnxruntime and tokenizers. No quantized assets are shipped.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import json
import sys
import shutil
import time
import numpy as np
import onnx
import onnxruntime as ort
from onnxruntime.quantization import quantize_dynamic, QuantType
from tokenizers import Tokenizer

files = Path(sys.argv[1])
pkg = Path(__file__).resolve().parents[1] / 'models_ms'
for f in json.loads((pkg / 'model_manifest.json').read_text())['files']:
    with (files / f['path']).open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != f['sha256']:
            raise ValueError(f['path'])
cfg = json.loads((pkg / 'inference_config.json').read_text())
ref = json.loads((pkg / 'self_check.json').read_text())
tok = Tokenizer.from_file(str(files / 'tokenizer/tokenizer.json'))
table = np.memmap(files / 'token_embeddings_fp16.bin', 'float16', 'r').reshape(-1, 768)
opts = ort.SessionOptions()
opts.intra_op_num_threads = 4


def session(path):
    return ort.InferenceSession(str(path), sess_options=opts, providers=['CPUExecutionProvider'])


def quantize(src, dst):
    graph = onnx.load(src)
    # The shipping graph explicitly casts external FP16 matrices to FP32. Expose these
    # as constant matrices for dynamic per-channel quantization of linear layers only.
    tensors = {v.name: v for v in graph.graph.initializer}
    for node in list(graph.graph.node):
        if node.op_type == 'Cast' and node.input[0] in tensors and node.output[0].startswith('onnx::MatMul'):
            w = tensors[node.input[0]]
            w.CopyFrom(onnx.numpy_helper.from_array(onnx.numpy_helper.to_array(w).astype('float32'), node.output[0]))
            graph.graph.node.remove(node)
    tmp = dst.with_name('float.onnx')
    onnx.save(graph, tmp)
    quantize_dynamic(tmp, dst, op_types_to_quantize=['MatMul'], per_channel=True, weight_type=QuantType.QInt8)
    print('INT8 MatMul count', sum(n.op_type == 'MatMulInteger' for n in onnx.load(dst).graph.node))


def sample(body, mode):
    prefix = cfg["prefixes"][mode]
    enc = tok.encode(prefix + body)
    head = next(i for i, (a, b) in enumerate(enc.offsets) if a >= len(prefix))
    return enc.ids, head


def run(model, samples):
    size = len(samples)
    length = max(len(ids) for ids, _ in samples)
    x = np.zeros((size, length, 768), 'f4')
    att = np.zeros((size, length), 'i8')
    mask = np.zeros_like(att)
    for i, (ids, head) in enumerate(samples):
        x[i, :len(ids)] = table[ids]
        att[i, :len(ids)] = 1
        mask[i, head:len(ids)-1] = 1
    inputs = dict(inputs_embeds=x, attention_mask=att, pooling_mask=mask)
    if 'chinese_marker_id' in cfg:
        inputs['is_chinese'] = np.array([ids[1] == cfg['chinese_marker_id'] for ids, _ in samples], dtype='f4')
    binary, seg, prop = model.run(None, inputs)
    return [np.r_[binary[i], seg[i, head:len(ids)-1], prop[i]] for i, (ids, head) in enumerate(samples)]


samples = [sample(ref['text'], 'zh')]
for mode, body in [('zh', '今天我们从这个镜头开始看，大家注意右边的树影。'),
                   ('zh', '看到最后我才明白，开头那趟车根本没开走。'),
                   ('zh', '首先，需要从多个维度分析这一问题。其次，应结合实际情况提出方案。')]:
    samples.extend(sample(body * n, mode) for n in (12, 16, 20))
target = np.r_[ref['binary_logits'], ref['segmentation_logits'], ref['proportion_logit']]
with TemporaryDirectory() as tmp:
    root = Path(tmp)
    fp, q = root / 'model.onnx', root / 'int8.onnx'
    fp.write_bytes((pkg / 'encoder_graph.onnx').read_bytes())
    shutil.copyfile(files / 'weights_fp16.bin', root / 'weights_fp16.bin')
    quantize(fp, q)
    # A second, different sequence with the same length tests the supported batching path.
    base = session(fp)
    for ids, head in samples[:3]:
        pair = [(ids, head), (ids[:head] + ids[head:-1][::-1] + ids[-1:], head)]
        delta = max(float(np.max(np.abs(a - run(base, [row])[0]))) for a, row in zip(run(base, pair), pair))
        print('equal-length batch', len(ids), 'max logit delta', delta)
        assert np.isfinite(delta) and delta <= 0.01
    del base
    baseline = None
    for path, batch in [(fp, 1), (fp, 2), (q, 1)]:
        model = session(path)
        run(model, samples[:batch])
        times = []
        for _ in range(3):
            start = time.perf_counter()
            results = [r for i in range(0, len(samples), batch) for r in run(model, samples[i:i+batch])]
            times.append(time.perf_counter() - start)
        if baseline is None:
            baseline = results
        diff = np.abs(np.concatenate(results) - np.concatenate(baseline))
        check = np.max(np.abs(results[0] - target))
        print(path.name, batch, 'median seconds', round(float(np.median(times)), 3),
              'max logit delta', diff.max(), 'self-check delta', check, 'pass', diff.max() <= ref['tolerance'] and check <= ref['tolerance'])
        del model
