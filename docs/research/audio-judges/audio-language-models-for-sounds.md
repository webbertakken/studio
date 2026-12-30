# Audio language models as judges of sound effects

Researched on 30 December 2026.
The question: which open model can hear a short game sound, compare it with a description, and say in words what to change?

## The answer in short

- **Use an audio language model for "does it fit the description?", and ask it yes/no questions.** Two independent papers found that a general question such as "how well does this match?" gives answers at the level of guessing. The same models become useful when the description is split into small yes/no questions.
- **Start with `Qwen/Qwen2.5-Omni-7B` and its fine-tune `cucl2/AnyAudio-Judge-7B`.** Both are Apache 2.0, share one architecture and fit in 16 GB once quantised.
- **Use `OpenMOSS-Team/MOSS-Audio-4B-Thinking` for the words.** It is Apache 2.0, fits in 16 GB unquantised and has the best public scores of any model that does.
- **The closest match to our task is `AutoAudioReasoningMOS/CoTTAGE`** (weights updated November 2026). It scores both fit and quality, and explains each score. It has no licence, so we may not use it until its authors grant one. With a licence it would be first on the shortlist.
- **Do not trust any open model to hear artefacts.** On the one benchmark for this, open models guess on sound effects. Measure artefacts with signal checks instead.
- **Do not put many takes in one prompt.** Open models do badly at that. Score each take alone, then compare the scores.
- **Nobody has published how these models do on sounds under 1 s.** We have to test that ourselves.

## How to read this report

- "Source says" marks what a card, paper or repository states. "Inferred" marks my own reasoning or arithmetic.
- Weight sizes come from the Hugging Face file list. One billion parameters in BF16 take 2 GB.
- "Revision" is the date and short hash of the newest commit in the model repository.
- MMAU, MMAU-Pro, MMAR and MMSU are question sets about audio, scored in per cent. MMSU is only about speech, so it matters least here.
- LCC is the correlation with human scores: 0 is no relation, 1 is perfect.

## What the evidence says about judging

### 1. The way of asking matters more than the model

**AnyAudio-Judge** (EMNLP, October 2026) asks whether a sound matches its description. Guessing gives 50%.
Results for English, on real and on generated sound effects ([paper](https://aclanthology.org/2026.emnlp-main.1249.pdf), table 2):

| Model                                  | One general question: real / generated | Small yes/no questions: real / generated |
| -------------------------------------- | -------------------------------------- | ---------------------------------------- |
| Qwen2.5-Omni-7B                        | 50.40 / 51.25                          | 67.40 / 76.25                            |
| Kimi-Audio-7B-Instruct                 | 51.30 / 49.58                          | 68.00 / 74.00                            |
| MiDashengLM                            | 50.20 / 51.33                          | 69.00 / 74.75                            |
| Audio Flamingo 3                       | 63.78 / 67.58                          | 67.60 / 68.42                            |
| Qwen3-Omni-30B-A3B-Instruct            | 54.10 / 58.75                          | 73.30 / 78.92                            |
| Gemini 2.5 Pro (yardstick)             | 70.23 / 72.60                          | 71.67 / 76.00                            |
| AnyAudio-Judge (30B, trained for this) | not given                              | **78.70 / 84.67**                        |

**AQAScore** (January 2026) reads the probability of the word "Yes" instead of asking for a score ([paper](https://arxiv.org/html/2601.14728), table 3).

- On pairs of clips rated by people, Qwen2.5-Omni-7B picked the better clip in 77.6% of cases this way.
- Asked for a score directly, the same model reached 61.0%.
- CLAPScore, the common embedding measure, reached 69.8 to 76.0%, depending on its checkpoint.
- Audio Flamingo 3 with reasoning did slightly worse than without: 72.4% against 73.6%.

Two later projects used this kind of judge to train sound generators.
[Resonate](https://arxiv.org/abs/2603.11661) uses AQAScore as its reward and reports better results than with CLAP.
[Kuan et al.](https://arxiv.org/abs/2607.13408) (Interspeech 2026) chose Qwen2.5-Omni-7B for evaluation, because it "performs best overall" against its 3B sibling and Audio Flamingo 3.

### 2. A judge for exactly our task exists: CoTTAGE

[CoTTAGE](https://arxiv.org/html/2611.17644v1) is a fine-tune of Qwen2.5-Omni-7B for generated sound.
It writes its reasoning, then a score from 1.00 to 5.00. It judges fit to the text and overall quality in two separate runs.
Its authors collected human quality scores for 10,362 clips.

Correlation with people (LCC, tables 1 and 2):

| Model                           | Fit: XACLE | Fit: RELATE | Fit: PAM  | Quality: PAM | Quality: Clotho |
| ------------------------------- | ---------- | ----------- | --------- | ------------ | --------------- |
| **CoTTAGE**                     | **0.685**  | **0.594**   | **0.657** | **0.611**    | **0.559**       |
| Gemini 3.1 Pro (yardstick)      | 0.551      | 0.471       | 0.473     | 0.404        | 0.512           |
| Qwen3-Omni-30B                  | 0.399      | 0.256       | 0.373     | 0.429        | 0.252           |
| Audio Flamingo 3                | 0.344      | 0.215       | 0.297     | 0.326        | 0.218           |
| Qwen2.5-Omni-7B, asked directly | 0.162      | 0.063       | 0.319     | 0.221        | 0.271           |
| Best Audiobox Aesthetics score  | n/a        | n/a         | n/a       | 0.464        | 0.487           |

The paper's own conclusion about untrained models: "open-source LALMs remain unreliable".
Its stated limits: clips under 30 s, no timestamps for faults, and little music in its training data.

### 3. Open models hardly hear artefacts

[MRMAD](https://arxiv.org/html/2608.22236v2) (August 2026, by Bose and two universities) tests whether models hear damage to a clip.
These are the results for sound effects (table 4):

| Model                                  | Name the damage | Which of two is worse | Rank three clips |
| -------------------------------------- | --------------- | --------------------- | ---------------- |
| Guessing                               | 25.00           | 50.00                 | 25.00            |
| Qwen3-Omni-30B-A3B-Thinking            | 31.43           | 58.75                 | 36.29            |
| Qwen3-Omni-30B-A3B-Instruct            | 31.33           | 52.95                 | 29.43            |
| MiMo-Audio-7B-Instruct                 | 31.05           | 51.05                 | 34.57            |
| Qwen2.5-Omni-7B                        | 29.90           | 50.67                 | 33.43            |
| Step-Audio-R1                          | 30.48           | 51.62                 | 27.43            |
| Audio Flamingo Next                    | 23.52           | 49.62                 | 31.71            |
| Gemini 3.1 Pro (yardstick)             | 91.05           | 92.10                 | 65.71            |
| People who are not experts, small test | 82.54           | 90.48                 | 80.95            |

There is a second limit. The models I checked take 16 kHz mono.
Inferred: they cannot hear anything above 8 kHz, nor the stereo image. A dull card snap and a crisp one can look alike to them.

### 4. Comparing several takes in one prompt is weak

- [MUGEN](https://arxiv.org/html/2603.09714v1) (March 2026) gives a model up to five clips and asks it to pick one. Qwen2.5-Omni-7B scored 28.69% overall and 10.80% on acoustic scenes and events. Voxtral-Small-24B scored 28.63%. Gemini 3 Pro scored 67.66 to 69.60%.
- MUGEN found that accuracy falls sharply as clips are added. Asking ten times in a shuffled order and taking the majority gave Qwen2.5-Omni-7B 2 points.
- [Audio-Reward-R1](https://aclanthology.org/2026.emnlp-main.144.pdf) (EMNLP 2026) asks which of two generated clips people prefer. Qwen2.5-Omni-7B scored 57.50%, Qwen3-Omni-Instruct 59.80%, Qwen3-Omni-Thinking 63.40%. Guessing gives 50%. Their trained judge scored 80.10%, but I found no weights.
- [AudioJudge](https://arxiv.org/pdf/2507.12705) studied speech. It found "significant verbosity and positional biases". Joining clips into one file with examples helped.

Inferred: score each take alone with the same questions. Use a pairwise prompt only for the last two takes, and ask it in both orders.

### 5. Sounds under 1 s

I found no study that reports accuracy by clip length below 1 s. What I did find:

- Source says: Qwen2.5-Omni turns about 40 ms of sound into one frame. Qwen3-Omni uses about 80 ms. MOSS-Audio makes 12.5 frames a second, which is also 80 ms.
- Inferred: a card snap of 0.3 s becomes about 8 frames in Qwen2.5-Omni, and about 4 in Qwen3-Omni and MOSS-Audio. The shape of an attack of a few milliseconds is mostly lost.
- Source says: LAION names "short transient attacks" among the hard failures it mined while tuning MOSS-Audio-8B ([card](https://huggingface.co/laion/timestamped-audio-captioning)). It corrected them with extra training.
- The benchmarks use longer clips. Sound clips in MRMAD last 8.1 s on average.
- Inferred: Qwen2.5-Omni is the safer first choice for very short sounds, because its frames are twice as fine.

Test this first, with sounds that Webber has already judged.
Try each sound in three forms: as it is, with silence after it, and repeated three times with gaps.

"Heard 60 times a match" is a second gap. No model or paper here tests whether a sound becomes tiring.
Turn that wish into yes/no questions, such as "is there a sharp high ring?" and "does it end within half a second?".

## Models that can run on our machines

### Qwen2.5-Omni-7B

- **Id and revision:** `Qwen/Qwen2.5-Omni-7B`, 30 April 2025, `ae9e1690`. There is no newer open Qwen Omni of this size.
- **Size:** 10.7 billion parameters with the speech output, 22.4 GB.
- **VRAM:** the card gives 31.11 GB in BF16 and 11.64 GB with [GPTQ-Int4](https://huggingface.co/Qwen/Qwen2.5-Omni-7B-GPTQ-Int4), both for a 15 s video. Audio alone needs less (inferred). The [llama.cpp files](https://huggingface.co/ggml-org/Qwen2.5-Omni-7B-GGUF) are 8.10 GB (Q8) or 4.68 GB (Q4), plus 1.55 GB for the audio and vision part. Inferred total: about 11 GB or 7 GB.
- **Input:** 16 kHz mono. I found no stated maximum length. Our 10 s is no problem.
- **Runs with:** transformers 4.57 (tested by CoTTAGE), vLLM, and llama.cpp's libmtmd.
- **Benchmarks:** MMAU 65.60, MMAU-Pro 52.20, MMAR 56.70, MMSU 61.32 ([MOSS-Audio card](https://huggingface.co/OpenMOSS-Team/MOSS-Audio-8B-Thinking)). MMAU for sound alone: 67.87 ([MiDashengLM card](https://huggingface.co/mispeech/midashenglm-7b-0804-fp32)).
- **Licence:** Apache 2.0. The repository holds the full licence text. Commercial use is allowed.
- **Two traps:** the 3B version is under the Qwen Research licence, where non-commercial "shall mean for research or evaluation purposes only". The ggml-org copy of the 7B carries the tag `qwen-research`, which contradicts Qwen's own licence file. Keep a copy of the original file.

### AnyAudio-Judge-7B and 30B

- **Ids and revisions:** `cucl2/AnyAudio-Judge-7B`, 2 June 2026, `f939a651`. `cucl2/AnyAudio-Judge-30B`, 2 June 2026, `7fd66d33`.
- **Size:** 7B: 8.9 billion parameters, 17.9 GB in BF16. 30B: 31.7 billion, 63.4 GB.
- **VRAM:** no measurement published. The 7B needs about 19 GB in BF16, or about 11 GB at 8 bits (inferred). There are no GGUF files yet. Its architecture is that of Qwen2.5-Omni, so llama.cpp should be able to convert it (inferred, not tried).
- **Input:** 16 kHz mono, through its base model.
- **Runs with:** `transformers>=4.46` and its own small package. A separate text model must split the description into questions.
- **Output:** yes or no for each question, a short piece of evidence, and an average score. The 30B was trained to answer as valid JSON.
- **Benchmarks:** see section 1 above. Those numbers belong to the 30B. The 7B has no published score, and it skipped the second training stage.
- **Warning:** an [open issue](https://github.com/CuCl-2/AnyAudio-Judge/issues/1) from July 2026 reports a correlation of 0.36 on the PAM set, where the paper says 0.614. I saw no answer from the authors.
- **Licence:** "Code and model weights: Apache-2.0". The base models are Apache 2.0 too. The training sets have their own terms, but we do not need them.

### MOSS-Audio (4B and 8B)

- **Ids and revisions:** `OpenMOSS-Team/MOSS-Audio-4B-Thinking`, 25 September 2026, `5163125c`. `OpenMOSS-Team/MOSS-Audio-8B-Thinking`, 25 September 2026, `aacbb803`. Instruct versions of both exist.
- **Size and VRAM:** 4B: 5.2 billion parameters, 10.4 GB in BF16, about 12 GB in use (inferred). 8B: 9.1 billion parameters, 18.1 GB in BF16, about 20 GB in use (inferred). I found no measured figure.
- **Input:** 16 kHz mono, up to about 10 minutes according to a reply on [GitHub](https://github.com/OpenMOSS/MOSS-Audio/issues/21).
- **Several clips:** the processor accepts a list of clips. I found no test of how well it compares them.
- **Runs with:** `transformers==4.57.1`, torch 2.9.1 with CUDA 12.8, Python 3.10 or newer. It also runs in the team's own branch of SGLang. The model list of llama.cpp does not include it.
- **Benchmarks** (its own card):

| Model                       | MMAU  | MMAU-Pro | MMAR  | MMSU  |
| --------------------------- | ----- | -------- | ----- | ----- |
| MOSS-Audio-4B-Thinking      | 77.64 | 60.75    | 63.91 | 71.20 |
| MOSS-Audio-8B-Thinking      | 77.33 | 64.92    | 66.53 | 75.52 |
| Qwen3-Omni-30B-A3B-Instruct | 75.00 | 61.22    | 66.40 | 69.00 |
| Gemini 3.1 Pro (yardstick)  | 81.10 | 73.47    | 83.70 | 81.30 |

- **Not tested as a judge** in any paper I found.
- **Licence:** "Models in MOSS-Audio are licensed under the Apache License 2.0." The code on GitHub has no licence file, and an [open issue](https://github.com/OpenMOSS/MOSS-Audio/issues/24) asks for one.
- **Way round the code gap:** `laion/timestamped-audio-captioning` (9 December 2026, `eb1584d6`, Apache 2.0) is a fine-tune of the 8B that ships its own model code. Whether LAION may license that code is not proven.

### CoTTAGE

- **Id and revision:** `AutoAudioReasoningMOS/CoTTAGE`, 13 November 2026, `f3d0fb04`.
- **Size and VRAM:** 22.4 GB on disk with the speech output, which its example switches off. Then about 18 GB of weights remain (inferred). At 8 bits it needs about 11 GB (inferred). No GGUF files exist.
- **Input:** 16 kHz mono, tested on clips under 30 s.
- **Runs with:** `transformers>=4.57,<5`, or ms-swift with vLLM. Python 3.10.
- **Output:** text in `<think>` tags and a number in `<score>` tags. That is easy to parse, but it is not JSON.
- **Licence: none.** The model card names no licence. I found no licence file in the [code repository](https://github.com/YuXiangLin1234/CoTTAGE), nor a licence on its data sets. The base model is Apache 2.0, but that does not license the changes. Without permission from the authors we have no right to use it.

### Qwen3-Omni-30B-A3B and its decision models

- **Ids and revisions:** `Qwen/Qwen3-Omni-30B-A3B-Thinking`, 22 September 2025, `2f443cfc`. `Qwen/Qwen3-Omni-30B-A3B-Instruct`, 22 September 2025, `26291f79`.
- **Size:** 31.7 billion parameters without speech output, about 3 billion active per word.
- **VRAM:** the card gives 68.74 GB for Thinking in BF16 with a 15 s video. The [llama.cpp files](https://huggingface.co/ggml-org/Qwen3-Omni-30B-A3B-Thinking-GGUF) are 18.56 GB (Q4) plus 1.33 GB. That fits an empty 24 GB card. With 16 GB free, part must run on the processor (inferred, speed unknown).
- **Input:** 16 kHz, more than 40 minutes according to its [report](https://arxiv.org/html/2509.17765).
- **Benchmarks:** see the MOSS-Audio table. It is the best open model on artefacts, though still weak.
- **Licence:** the card says Apache 2.0, and the GitHub repository holds the full text. Commercial use is allowed.
- **Decision models on this base:** they pick from options that we supply, and give a probability for each. They write no advice.
  - `decagon-ai/Decibel-30B-A3B-v0` (25 November 2026, `297fd7ec`, Apache 2.0). MMAU test-mini 78.7, MMAR 71.9, MMSU 75.4. Measured: "62.9 GiB peak at batch 1".
  - `Cloudflare/clef-omni` (10 November 2026, `189097bd`, Apache 2.0). MMAU test-mini 77.3 and MMAR 70.5, as measured by Decagon. A community Q4 file is 18.6 GB.

### Ming-3.0-audio-tiny

- **Id and revision:** `inclusionAI/Ming-3.0-audio-tiny`, 18 November 2026, `299d2c58`.
- **Size:** 9.3 billion parameters, 2.7 billion active. The listening part is 17.7 GB in BF16.
- **VRAM, measured:** 11,596 MiB peak at Q4 with [audio.cpp](https://huggingface.co/audio-cpp/Ming-3.0-Audio-Tiny-GGUF), on recordings of 153 s and 1,245 s.
- **Runs with:** custom transformers code, SGLang or audio.cpp. It does not run in llama.cpp, so our worker could only run it as PyTorch on a nearly empty 24 GB card.
- **Benchmarks (its card):** MMAU 75.90, MMAU-Pro 56.42, MMAR 67.70, MMSU 73.06.
- **Licence:** MIT for the model. Commercial use is allowed.

### Smaller or weaker options

| Model                                   | Revision                | Why it is not on the shortlist                                                                                                                                          | Licence                                                      |
| --------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `google/gemma-4-12B-it`                 | 30 Oct 2026, `43c9d014` | The card promises speech recognition and translation, not sound. A decision model built on it scored 63.10 on MMAU. Audio up to 30 s. Runs in llama.cpp, 12.7 GB at Q8. | Apache 2.0                                                   |
| `google/gemma-4-E4B-it`                 | 3 Nov 2026, `4ecc2ba6`  | MMAR 49.10, measured by Liquid AI.                                                                                                                                      | Apache 2.0                                                   |
| `LiquidAI/LFM3-Omni-2B`                 | 18 Dec 2026, `481be81f` | MMAR 51.40. Tiny: 1.8 GB at Q8 plus 0.5 GB. Runs in llama.cpp.                                                                                                          | LFM 1.0: commercial use only below 10 million dollars a year |
| `mispeech/midashenglm-7b-0804-fp32`     | 17 Mar 2026, `64d40b76` | MMAU 66.30, sound 68.47. No gain over Qwen2.5-Omni in the yes/no test.                                                                                                  | Apache 2.0                                                   |
| `moonshotai/Kimi-Audio-7B-Instruct`     | 29 May 2025, `9a82a84c` | MMAU for sound is good at 74.17, but the yes/no results equal Qwen2.5-Omni. Older.                                                                                      | MIT, parts Apache 2.0                                        |
| `XiaomiMiMo/MiMo-Audio-7B-Instruct`     | 27 Nov 2026, `8a2c84e1` | MMAU 74.90, MMAU-Pro 53.35. About 16 GB of weights. A fair reserve.                                                                                                     | MIT                                                          |
| `stepfun-ai/Step-Audio-2-mini`          | 14 Feb 2026, `e36fdd5d` | At guessing level on artefacts. Needs transformers 4.49.                                                                                                                | Apache 2.0                                                   |
| `mistralai/Voxtral-Small-24B-2507`      | 20 Dec 2025, `da5b4240` | Made for speech. 28.63 on MUGEN.                                                                                                                                        | Apache 2.0                                                   |
| `microsoft/Phi-4-multimodal-instruct`   | 10 Dec 2025, `93f923e1` | MMAR 44.69, 26.29 on MUGEN.                                                                                                                                             | MIT                                                          |
| `DeSTA-ntu/DeSTA2.5-Audio-Llama-3.1-8B` | 23 Dec 2026, `d8bd0f5e` | 24.91 on MUGEN.                                                                                                                                                         | Llama 3.1 licence                                            |
| `openbmb/MiniCPM-o-4_5`                 | 9 Nov 2026, `fb09628e`  | MMAU-Pro only 39.65.                                                                                                                                                    | Apache 2.0                                                   |

SALMONN, InternOmni and GLM-4-Voice have had no new open release that judges sound.
SALMONN-7B scored at guessing level on MRMAD. The newer SALMONN work is about video.

## Models that fall away

**Because of the licence**

- **Audio Flamingo Next** (`nvidia/audio-flamingo-next-hf`, 13 May 2026, `5634886e`; also Think and Captioner). MMAU 74.20 to 75.76. Its licence says the work may be used only "non-commercially", and adds: "'non-commercially' means for academic purposes only."
- **Qwen-Audio-3.1-Jev** (`FunAudioLLM/Qwen-Audio-3.1-Jev`, 27 December 2026, `eb184b5c`). It has a score mode for "audio quality", which is what we want. It is CC BY-NC-SA 4.0, so non-commercial, and needs about 64.9 GiB. The Tiny version has the same licence.
- **AudioJev** (`shlv/AudioJev`, 2 October 2026, `d23dddb9`). Its base is Qwen2.5-Omni-3B, which "requires a separate license from Alibaba Cloud for commercial use".

**Because of the size** (none fits in 16 GB; at best a Q4 file just fits an empty 24 GB card)

- **MiniCPM-o 5.5** (`openbmb/MiniCPM-o-5_5`, 29 December 2026, `b2edea78`, Apache 2.0). Released two days ago. MMAU 79.6, MMSU 71.2. Its Q4 file is 21.2 GB plus 0.6 GB for audio. That leaves little room on an empty 24 GB card. Look again when smaller files appear.
- **Realtime1-Mini-Thinker** (`fishaudio/realtime1-mini-thinker`, 25 December 2026, `1c993802`). MMAU test-mini 76.9. Q4 is 20.6 GB. Its licence allows commercial use only while yearly revenue is below 500,000 dollars.
- **Nemotron 3 Nano Omni** (`nvidia/Nemotron-3-Nano-Omni-30B-A3B-Reasoning-BF16`, 24 August 2026, `e5e99324`). MMAU 74.62. Q4 is 22.4 GB plus 1.7 GB. The card says it is "available for commercial use".
- **Step-Audio-R1.1** (14 February 2026, `8abb296c`, Apache 2.0). 67 GB. MMAU-Pro 60.80.
- **Ming-3.0-audio-flash** (18 November 2026, `f32a52c7`, MIT). 259 GB. MMAU 82.00.

**Because the weights are closed** (yardsticks only)

- Qwen3.5-Omni and Qwen3.8-Omni. Qwen's page on Hugging Face still lists Qwen3-Omni as its newest open Omni model.
- Qwen3.8-Omni-Flash scores 81.80 to 82.30 on MMAU and up to 73.80 on MMAU-Pro, according to the Ming card.

## Answers as JSON

- In llama.cpp the server can force any model to follow a JSON schema (`json_schema`). It can also return word probabilities (`n_probs`), which the yes/no method needs ([server guide](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)).
- So valid JSON does not depend on the model. Whether the content is right does.
- llama.cpp warns when it loads audio: "audio input is in experimental stage and may have reduced quality". Compare its answers with those of transformers on the same 20 sounds before we rely on it.

## How I would build the judge (inferred from the evidence)

1. A text model splits the brief into 5 to 10 yes/no questions.
2. Signal checks measure clipping, noise, length, loudness, silence at the start and energy above 8 kHz. They run on the original 44.1 or 48 kHz file.
3. The judge answers each question for each take alone. Read the probability of "yes", and average.
4. A second model hears only the best few takes. It gets the failed questions and the measurements, and writes what to change.
5. Webber's own choices are the test. Keep the judge only if it agrees with him more often than CLAP does.

## Shortlist

1. **`Qwen/Qwen2.5-Omni-7B`, asked in yes/no questions.** It has the most published evidence as a judge of generated sound. It has a clear Apache 2.0 licence, official llama.cpp files and the finest time steps. It needs 7 to 11 GB.
2. **`cucl2/AnyAudio-Judge-7B`.** It is the only commercially usable model here that was trained for this job and may fit in 16 GB. Run it beside number 1 on the same sounds. It is second because the 7B has no published score and one user could not repeat the paper's result.
3. **`OpenMOSS-Team/MOSS-Audio-4B-Thinking`, for the words.** It has the best general scores of the models that fit in 16 GB unquantised. Use the 8B when a 24 GB card is empty. Settle the missing code licence first.
4. **`AutoAudioReasoningMOS/CoTTAGE`, once it has a licence.** It has the best match with people on fit and on quality, and it explains itself. Ask the authors for Apache 2.0. If they agree, it moves to first place.
5. **`Qwen/Qwen3-Omni-30B-A3B-Thinking` at Q4.** It is the best open model on artefacts and on choosing between two clips. It needs an empty 24 GB card. Use it as a second opinion on the final takes.
6. **`inclusionAI/Ming-3.0-audio-tiny`.** MIT licence, recent, and with a measured 11.6 GB. It is last because our worker cannot run its small version, and nobody has tested it as a judge.

## What I could not verify

- How any of these models does on sounds under 1 s. I found no numbers, and I ran no model for this report.
- Whether any of them notices that a sound becomes tiring after many plays.
- The real VRAM use for a clip of 10 s or less. Except where I quote a figure, the numbers are arithmetic.
- The score of AnyAudio-Judge-7B, and whether the paper's result on PAM can be repeated.
- Whether AnyAudio-Judge-7B and CoTTAGE convert to GGUF without loss.
- How much quality llama.cpp loses on audio compared with transformers.
- Who may license the MOSS-Audio code, and whether the CoTTAGE authors will grant a licence.
- Whether training on the output of closed models adds limits. CoTTAGE learned from explanations by Gemini 3.1 Pro. AnyAudio-Judge used Gemini to check its data. This is a legal question.
- Scores across cards are not strictly comparable. Qwen3-Omni-Instruct gets 75.0, 77.5 or 79.2 on MMAU, depending on who measured it and on which part of the set.
- Most scores of the newest models come from their own makers.
