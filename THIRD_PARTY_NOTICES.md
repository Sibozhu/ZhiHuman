# Third-party notices

The extension bundles these runtime dependencies. Each keeps its upstream license.

| Component | License | Included notices |
| --- | --- | --- |
| ONNX Runtime Web | MIT | [Microsoft license](LICENSES/ONNX-Runtime-MIT.txt) and [upstream third-party notices](LICENSES/ONNX-Runtime-ThirdPartyNotices.txt) |
| Hugging Face Tokenizers for JS | Apache-2.0 | [Apache License 2.0](LICENSES/Apache-2.0.txt) |
| Mozilla Readability | Apache-2.0 | [Readability attribution](LICENSES/Readability.txt) and [Apache License 2.0](LICENSES/Apache-2.0.txt) |
| PDF.js (`pdfjs-dist`) | Apache-2.0 | [Apache License 2.0](LICENSES/Apache-2.0.txt) |
| Adobe CMap resources, shipped with PDF.js for CJK PDFs | BSD-3-Clause | [Adobe CMap license](LICENSES/Adobe-CMaps.txt) |

## Detection model

The extension includes an ONNX inference graph with external parameter references, a download manifest, and an original self-test fixture. On first use, Chrome downloads the model's published checkpoint (`model.safetensors`, half precision) and tokenizer directly from repositories maintained by the model publisher and its mirror: [Hugging Face](https://huggingface.co/chengli-thu/laya-multilingual-zh-ai-detector-023), [ModelScope](https://modelscope.cn/models/LuoTuo2023/laya-multilingual-zh-ai-detector-023). The files the browser runs are made from that checkpoint on the device (tensors are copied, transposed, or widened to single precision; the result is verified by SHA-256) and the checkpoint is then deleted. Nothing is uploaded.

The fine-tuned detector is based on `convaiinnovations/laya-multilingual`, whose model card lists Apache-2.0. The model and tokenizer retain the terms set by their upstream publishers. The project's MIT license covers the original extension code. [Base model card](https://huggingface.co/convaiinnovations/laya-multilingual).
