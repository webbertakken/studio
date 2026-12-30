# Audio language models that can rank music

Read on 30 December 2026. The question: which open model can hear about 20 songs, rank them by fit to a theme and a
setting, and say why, on our own cards.

Marks: **[S]** a source says it, linked beside it or at the top of its section. **[C]** worked out here from published
numbers. **[I]** inferred here.

## The answer in short

- I found no proof that an open talking model ranks instrumental music as people do. The one general open model with a
  recent test, Qwen3-Omni, agrees with people on 53.75% to 60.4% of pairs for quality. Guessing gives 50%. **[S]**
- Two people agree with each other on only 72.4% of pairs for quality and 69.1% for following the prompt. **[S]**
  A judge near those numbers is about as good as one more listener. **[I]**
- Small scoring models beat the talking models at choosing. Most reach 64% to 78%, but they give no reasons. **[S]**
- So split the work. Small scorers and pairwise votes make the order. A talking model gives the words. **[I]**
- **MOSS-Music-8B-Instruct** is the talking model to build on. It is Apache-2.0, trained on music, takes a whole song,
  and fits in about 12 GB at 8 bits. **[S]** for the first three, **[C]** for the memory.
- The Flamingo family is strong, but its licence says "for academic purposes only". It is out for a commercial studio.
- Never give a model all 20 songs at once. Compare two at a time, in both orders.
- Use the order to drop the weak half, not to pick the winner. At 70% agreement, the best of 20 songs is ranked first
  27% of the time and lands in the first eight 84% of the time. **[C]**

## 1. Models that talk about music

Every model here hears **mono at 16 kHz** where its source states a rate. So it misses stereo width and all above 8 kHz.
**[C]** ACE's songs are 48 kHz stereo, so hiss, shimmer and a collapsed stereo image need other checks.

### 1.1 The table

"Weights" is the sum of the weight files on Hugging Face. The revision is the last commit on the main branch.

| Model (Hugging Face id)                             | Revision                                     | Parameters, weights                  | Longest audio                          | Several songs in one prompt       | Commercial use           |
| --------------------------------------------------- | -------------------------------------------- | ------------------------------------ | -------------------------------------- | --------------------------------- | ------------------------ |
| `OpenMOSS-Team/MOSS-Music-8B-Instruct`, `-Thinking` | 2026-12-03 `bf0bacb6`, `bd5c62b6`            | 9.05 B, 18.1 GB BF16                 | about 45 min by context **[C]**        | the code accepts it, untested     | yes, Apache-2.0, see 1.2 |
| `Qwen/Qwen3-Omni-30B-A3B-Instruct`                  | 2025-09-22 `26291f79`                        | 35.3 B, 70.5 GB BF16                 | 40 min                                 | yes, the card's example allows 3  | yes, Apache-2.0          |
| `ACE-Music/acestep-captioner`                       | 2026-02-03 `7109e9af`                        | 10.7 B with its speech part, 22.4 GB | not stated                             | not stated                        | yes, tagged MIT          |
| `openbmb/MiniCPM-o-5_5`                             | 2026-12-29 `b2edea78`                        | 35.9 B, 72.7 GB BF16                 | not stated for one file                | not stated                        | yes, Apache-2.0          |
| `google/gemma-4-12B-it`                             | 2026-10-30 `43c9d014`                        | 12.0 B, 23.9 GB BF16                 | **30 s**                               | not stated for audio              | yes, Apache-2.0          |
| `nvidia/music-flamingo-2601-hf`, `-think-2601-hf`   | 2026-04-09 `6b5be086`, 2026-04-07 `cbd8dec3` | 8.27 B, 16.5 GB BF16                 | 20 min                                 | not stated                        | **no**                   |
| `nvidia/audio-flamingo-next-hf`                     | 2026-05-13 `5634886e`                        | 8.27 B, 16.5 GB BF16                 | 30 min                                 | yes, trained on 1 M such examples | **no**                   |
| `WuqnEl/MuseCritic`                                 | 2026-08-13 `a1fec438`                        | 9.07 B, 18.1 GB BF16                 | whole songs, 10,000 tokens in training | no, one song                      | unclear, see 1.6         |

### 1.2 MOSS-Music-8B-Instruct and Thinking

Sources: [card](https://huggingface.co/OpenMOSS-Team/MOSS-Music-8B-Instruct),
[repository](https://github.com/OpenMOSS/MOSS-Music), released 1 May 2026.

- **Build.** Its own audio encoder at 12.5 tokens a second, on Qwen3-8B. It puts a time mark in every 2 s. **[S]**
- **Length.** The context is 40,960 tokens. **[S]** A 3 minute song takes about 2,470 tokens and a 4 minute song about
  3,310, time marks included. **[C]** Two songs of 3 minutes fit with ease. Twenty take about 49,000 and do not fit. **[C]**
- **Several songs.** The processor takes a list of audios. **[S]** No source tests it with more than one song.
- **Package.** `transformers==4.57.1` and `torch==2.9.1+cu128`, Python 3.10 or later, with the repository's own code. **[S]**
  A [pull request](https://github.com/OpenMOSS/MOSS-Music/pull/9) for transformers 5 has waited since 6 December.
- **SGLang.** The makers "strongly recommend using SGLang Serving for inference". **[S]** In May they fixed looping
  output in the plain transformers path ([issue 1](https://github.com/OpenMOSS/MOSS-Music/issues/1)).
- **llama.cpp.** I found no MOSS projector in libmtmd. A [GGUF](https://huggingface.co/scragnog/MOSS-Music-8B-Instruct-GGUF)
  exists for one app, and its card says the files are "**not** usable with llama.cpp alone".
- **Memory.** I found no full measurement. BF16 needs 19 to 20 GB, so an almost empty 4090. **[C]** At 8 bits the
  language part is 8.7 GB and the ears 1.7 GB, both real file sizes. Two songs add 0.8 GB of cache and the runtime about
  1 GB, so about 12 GB. **[C]** Pull request 9 says 8 bits with an 8 GB cap "runs on a 16 GB AMD GPU". **[S]**
- **A trap.** `from_pretrained` leaves the time marks off unless `enable_time_marker=True` is passed. The converter of the
  GGUF says quality "collapses" without them. **[S]**

Benchmarks, all from the makers' own card, where they place themselves first:

| Model                              | Mean of 8 music question sets | MuChoMusic | MMAU-Pro music | Caption score on SDD, 1 to 5 |
| ---------------------------------- | ----------------------------: | ---------: | -------------: | ---------------------------: |
| MOSS-Music-8B-Instruct             |                     **80.38** |  **89.39** |          71.02 |                     **4.58** |
| Gemini 3.1 Pro (hosted, yardstick) |                         75.17 |      79.53 |      **73.06** |                         4.48 |
| MOSS-Music-8B-Thinking             |                         74.26 |      82.90 |          67.98 |                         4.45 |
| Music Flamingo                     |                         73.87 |      74.58 |          65.60 |                         4.26 |
| Audio Flamingo Next                |                         69.89 |      75.62 |          61.64 |                         4.16 |
| Qwen3-Omni-30B-A3B                 |                         66.75 |      78.77 |          66.27 |                         4.02 |

- The caption score is given by GPT-5.4, not by people. **[S]** The Thinking variant is worse than Instruct on questions.
- On "scene / use case", the nearest thing to our question, MOSS-Music-8B-Instruct gets 4.24. Qwen3-Omni gets 4.50 and
  Gemini 4.82. **[S]** This is the one column where the older Qwen beats it.

An independent check is less kind ([Heard or Read?, EMNLP 2026](https://aclanthology.org/2026.emnlp-main.950.pdf)).

- The authors keep only the questions that cannot be guessed from the text. MOSS-Music gets 56.3% with the sound and
  42.3% without it. Audio Flamingo 3 gets 58.5% and 39.2%. Chance is 25%. **[S]**
- "a substantial part of MOSS's audio benefit is lyric transcription." **[S]** Our songs are mostly instrumental, so
  expect less than the card promises. **[I]**
- Asking it to think about the audio first made MOSS-Music worse. **[S]**

Licence:

- Card: "Models in MOSS-Music are licensed under the Apache License 2.0." The base, Qwen3-8B, is Apache-2.0 too.
- The **code** has no licence file. Someone asked on 2 December and nobody has answered
  ([issue 8](https://github.com/OpenMOSS/MOSS-Music/issues/8)). The copy of the model code beside the weights on
  Hugging Face falls under that card's Apache-2.0 tag. **[I]** Use that copy.
- The card says the training text was partly written by Music Flamingo, which is non-commercial. Someone asked whether
  the weights are free of that on 14 December, also without an answer
  ([issue 10](https://github.com/OpenMOSS/MOSS-Music/issues/10)). The grant to us is still plain Apache-2.0.

### 1.3 Qwen3-Omni, and the Qwen line after it

Sources: [card](https://huggingface.co/Qwen/Qwen3-Omni-30B-A3B-Instruct), [paper](https://arxiv.org/abs/2509.17765).

- This is still the newest Qwen Omni with open weights. Qwen3.5-Omni came in April 2026, but I found no weights in
  Qwen's Hugging Face account. Qwen4-35B-A3B (3 December 2026) is open and takes pictures and text, not sound. **[S]**
- It "can process audio recordings up to 40 minutes". Context 65,536 tokens. transformers 4.57 or later. **[S]**
- **llama.cpp** supports it by name. The Q4_K_M file is 18.6 GB and the audio part 1.3 GB at Q8. **[S]** That is 19.9 GB
  before the cache. **[C]** It does not fit in 16 GB unless some expert layers stay in main memory.
- **As a judge it is weak.** See 2.1. It also leans on the order: its votes for "A" on quality went from
  52.0% to 59.3% when the same pairs were shown reversed (CMI-RewardBench, table 8). **[S]**
- Licence: the weights are tagged `apache-2.0`, so commercial use is allowed.
- `Qwen/Qwen3-Omni-30B-A3B-Captioner` takes one audio, **no text prompt**, and advises "no more than 30 seconds". **[S]**
  It cannot be told the theme, so it cannot judge fit.

### 1.4 The captioner of ACE

Sources: [card](https://huggingface.co/ACE-Music/acestep-captioner), [report](https://arxiv.org/abs/2602.00744).

- It is Qwen2.5-Omni-7B, tuned to write the captions that ACE-Step 1.5 was trained on. **[S]** So its words are words
  that ACE understands, and its caption can go back in as the next prompt. **[I]**
- It takes one fixed prompt: "Describe this audio in detail". It describes and does not judge. **[S]**
- The card claims its "Accuracy surpasses Gemini Pro 2.5", without a table. Treat it as unproven.
- **Memory, measured.** The Q4_K_M GGUF used "about **6.9 GiB of VRAM**" on an RTX 4070 Ti SUPER and wrote a caption of a
  one-minute clip in "about **1.5 seconds**" ([GGUF card](https://huggingface.co/dernet/acestep-captioner-GGUF)).
- Stock llama.cpp loads the files, but the converter says it "handled this model's audio input incorrectly" and added
  silent parts to some clips. They ship a patch. The transformers path avoids this. **[S]**
- Licence: the card says `mit` and its base is Apache-2.0, so commercial use is allowed.

### 1.5 The Flamingo family: strong, and closed to us

Sources: [Music Flamingo](https://huggingface.co/nvidia/music-flamingo-2601-hf),
[Audio Flamingo Next](https://huggingface.co/nvidia/audio-flamingo-next-hf), [paper](https://arxiv.org/abs/2604.10905).

- Music Flamingo reads 30 s windows, 20 minutes at most. It is in transformers since 30 March 2026 and in libmtmd. **[S]**
- Audio Flamingo Next is the newest of the line (April 2026). It takes 30 minutes and expects "mono `16 kHz` audio". **[S]**
  By MOSS's table it is worse at music than Music Flamingo, to which I found no direct successor.
- A Q5 build ran whole songs on an 8 GB RTX 4070 ([card](https://huggingface.co/DeimantasLT/music-flamingo-dlt-gguf)). **[S]**
- **Licence.** The cards say: "This model is for non-commercial research purposes only." The licence says: "The Work and
  any derivative works thereof only may be used or intended for use non-commercially", and then: "As used herein,
  'non-commercially' means for academic purposes only." Choosing music for a game we sell is outside that. **[I]**

### 1.6 MuseCritic: the right idea, the wrong music

Source: [paper](https://arxiv.org/abs/2608.11755), August 2026, revised 24 December 2026.

- It writes a critique first and scores the song from its own critique. It is MOSS-Audio-8B-Instruct, tuned on SongEval.
- On 200 held-out songs its rank correlation with experts is 0.884. Gemini 3.1 Pro gets about 0.57. **[S]** for the
  first, **[C]** for the second, from five dimensions.
- On Music Arena it agrees with people on 71.35% of 733 pairs. Qwen3-Omni gets 53.75% on the same pairs. **[S]**
- On the independent MIREX test it falls to 55.4%, and to **46.7% on instrumental music**. That is below a coin. **[S]**
- The authors name a limit: it "is trained primarily on the Chinese and English vocal songs in SongEval". **[S]**
- A lesson for us: with critiques from the untuned MOSS-Audio, the correlation dropped from 0.884 to 0.666. **[S]**
  Free text from an untuned model carries less truth than it seems to. **[I]**
- Licence: weights tagged Apache-2.0, no licence found on the code, training data (SongEval) CC BY-NC-SA 4.0.

### 1.7 Looked at and set aside

| Model                                                                                               | Why not                                                                                                                                                                               |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openbmb/MiniCPM-o-5_5`                                                                             | Two days old. MMAU 79.6 in all, no music score. Q4 is 21.2 GB plus 0.6 GB for audio, too large for 16 GB. Look again in a month.                                                      |
| `google/gemma-4-12B-it`, `E4B`                                                                      | "Audio supports a maximum length of 30 seconds." A song would have to be cut in pieces.                                                                                               |
| `nvidia/Nemotron-3-Nano-Omni-30B-A3B`                                                               | Takes an hour of audio, but the ears are Parakeet, a "speech encoder". 66 GB in BF16.                                                                                                 |
| `XiaomiMiMo/MiMo-Audio-7B-Instruct`                                                                 | MIT and 16 GB. MOSS's table puts it at 67.94, below MOSS-Music.                                                                                                                       |
| `stepfun-ai/Step-Audio-R1.1`, `inclusionAI/Ming-flash-omni-2.0`, `fishaudio/realtime1-mini-thinker` | 67, 236 and 72 GB. Too large.                                                                                                                                                         |
| GaMMA (May 2026)                                                                                    | A [paper](https://arxiv.org/abs/2605.00371) with code. Its collection of weights answers 404.                                                                                         |
| MU-LLaMA, MuMu-LLaMA, LLark (2023, 2024)                                                            | MU-LLaMA is "equivalent to no listening" in the EMNLP test, and its code is GPL-3. MuMu-LLaMA has MIT code and is older than all of the above. For LLark I found code and no weights. |
| `amaai-lab/SonicVerse`, `tencent/SongPrep-7B`                                                       | SonicVerse is a captioner on MERT-v1-95M, CC BY-NC. SongPrep transcribes lyrics and structure, "only for academic purposes".                                                          |
| HeartMuLa, YuE2                                                                                     | They make music. Their listening parts do lyrics or features. `m-a-p/MERT-v2-FullSong` is CC BY-NC 4.0.                                                                               |
| PolyAudio (ACL 2026)                                                                                | Built to compare several clips. I found no weights. Its base, Audio Flamingo 3, is non-commercial.                                                                                    |

## 2. How far a model's judgement of music agrees with people

### 2.1 The main evidence: CMI-RewardBench (ICML 2026)

Source: [paper](https://arxiv.org/abs/2603.00610), tables 2, 3 and 6. All **[S]**. "Agreement" is the share of pairs where
the model prefers the song that a person preferred.

| Judge                                   | Quality, Music Arena | Quality, CMI-Pref | Fit to a text prompt, CMI-Pref | Licence for us      |
| --------------------------------------- | -------------------: | ----------------: | -----------------------------: | ------------------- |
| SongEval                                |            **73.88** |             72.40 |                           none | no, CC BY-NC-SA 4.0 |
| CMI-RM, tuned on CMI-Pref               |                71.41 |         **77.80** |                          64.80 | no, CC BY-NC 4.0    |
| Audiobox Aesthetics, production quality |                67.54 |             73.80 |                           none | **yes, CC BY 4.0**  |
| Audiobox Aesthetics, enjoyment          |                64.25 |             71.80 |                           none | **yes, CC BY 4.0**  |
| CLAP, music checkpoint                  |                 none |              none |                      **67.20** | **yes**             |
| MuQ-MuLan                               |                 none |              none |                          64.80 | no, CC BY-NC 4.0    |
| Gemini 2.5 Pro (hosted)                 |                69.75 |             70.00 |                          71.20 | yardstick           |
| Gemini 3 Pro (hosted)                   |                68.85 |             65.80 |                          67.20 | yardstick           |
| Qwen3-Omni                              |                59.63 |             60.40 |                          67.20 | yes                 |
| Qwen2.5-Omni                            |                36.05 |             17.40 |                          31.20 | yes                 |
| Two people with each other              |                 none |              72.4 |                           69.1 |                     |

- For **fit to a text**, Qwen3-Omni is as good as CLAP and as Gemini 3 Pro. For **quality** it is close to guessing.
- Qwen2.5-Omni scores below chance. The authors say of Qwen2-Audio that it writes captions instead of an answer. Reading
  the odds of "A" and "B" instead of the text avoids that. **[I]**
- Krippendorff's alpha between people is 0.447 for quality and 0.382 for following the prompt, so taste differs a lot.

### 2.2 The independent test: MIREX 2026

Source: [results](https://futuremirex.com/mirex/wiki/2026:Music_Evaluation_via_CMI-RewardBench_Results), read through the
organisers' mirror. All **[S]**.

| System                                            | All, 249 pairs | Instrumental, 300+ pairs |
| ------------------------------------------------- | -------------: | -----------------------: |
| CloudEar                                          |       **73.9** |                     72.6 |
| SongEval                                          |           72.7 |                     72.0 |
| A pairwise model on MuQ, MERT, MuLan and SongEval |           72.3 |                 **75.4** |
| CMI-RM                                            |           65.9 |                     69.2 |
| TuneJury                                          |           64.3 |                     66.0 |
| Always answer "B"                                 |           59.0 |                     56.1 |
| MuseCritic, a talking model                       |           55.4 |                     46.7 |

- With 249 pairs the standard error is about 3 points. **[C]** The first three are not clearly different.
- The one entry I know to be built on an audio language model lost to always answering "B".
- The best scorers lean on MuQ or MERT, whose weights are CC BY-NC 4.0.

### 2.3 Scorers grow old

- On 799 votes cast after its training, in February and March 2026, every version of TuneJury fell to between 53% and 56%
  ([card](https://huggingface.co/TuneJury/tunejury)). **[S]**
- [Another team](http://futuremirex.com/portal/wp-content/uploads/2026/music-evaluation-via-cmi-rewardbench/first_submission.pdf)
  measured CMI-RM at 75.6% on votes of June and July 2026. **[S]** I cannot explain the difference between the two results.
  So test any scorer on our own ACE songs before trusting it. **[I]**

### 2.4 Several songs in one prompt

- MUGEN gives a model five clips and asks which fits a condition ([paper](https://arxiv.org/abs/2603.09714)). On music
  Qwen2.5-Omni gets 53.2%, Audio Flamingo 3 **1.2%** and Gemini 3 Pro about 69%. Chance is 20%. **[S]** With five clips
  Qwen2.5-Omni keeps about 66% of the accuracy it has with two. **[S]**
- Shuffling the order and voting gained up to 6.28 points. Thinking step by step gave little or hurt. **[S]**
- [LAMAR-Bench](https://zenodo.org/records/22857938) goes up to 19 clips, but on podcasts. I found no test of 20 whole
  songs in one prompt. The trend says it would fail. **[I]**

### 2.5 Bias and made-up reasons

- **Order.** Over six text judges the same question flipped on 11% to 14% of repeats, and 2026 judges decide 21% to 41%
  of matched pairs by slot ([The Coin Flip Judge?](https://aclanthology.org/2026.groundlm-1.64.pdf)). **[S]** These are
  text models. The speech study [AudioJudge](https://aclanthology.org/2026.eacl-long.168.pdf) finds the same bias, smaller.
- **Length.** In AudioJudge, judges prefer the longer answer when people call it a tie. **[S]** Cut songs to one length. **[I]**
- **Invented facts.** Over nine models, 41% to 66% of the checkable claims in free descriptions were wrong, and 10% to 23%
  of those on mood and style ([MuseDiag](https://arxiv.org/abs/2609.20195)). **[S]** MOSS-Music was not among them.
- **Unsteady numbers.** One MOSS-Music encode gave "120 BPM" and "approximately 128" for a track of 123. That app takes
  tempo and key from Essentia instead ([card](https://huggingface.co/scragnog/MOSS-Music-8B-Instruct-GGUF)). **[S]**

## 3. The small scorers we may use

| Model                                                     | Revision              | What it needs                                 | Hears                                 | Licence                                    |
| --------------------------------------------------------- | --------------------- | --------------------------------------------- | ------------------------------------- | ------------------------------------------ |
| `facebook/audiobox-aesthetics`                            | 2025-03-04 `9b1dd8e5` | 0.10 B, package `audiobox_aesthetics`         | mono 16 kHz, 10 s windows             | CC BY 4.0: commercial use with credit      |
| `laion/clap2-large-audioxl-s1B`                           | 2026-12-02 `38a42731` | 0.34 B, OpenCLIP or transformers              | mono 32 kHz, trained on 30 s at most  | Apache-2.0                                 |
| `laion/larger_clap_music`                                 | 2023-10-30 `a0b4534a` | 0.78 GB, transformers                         | mono 48 kHz **[I]**                   | Apache-2.0                                 |
| `TuneJury/tunejury`, file `B2S_clap2_small_audio_text.pt` | 2026-11-13 `fc8cdbcc` | 7 MB on CLAP2-Small, `open_clip_torch==4.2.2` | mono, four windows of 30 s at most    | file Apache-2.0, see below                 |
| `laion/humaneness-music-ears`                             | 2026-12-28 `a311decb` | 1.0 GB in all                                 | windows of 20 s, and of 3 s for flaws | MITNC-1.1: allowed for us, not open source |

- Each needs 1 to 3 GB at most, so they can sit beside MOSS-Music on one card. **[C]**
- **TuneJury B2S** reads the prompt as well as the sound. It agrees with people on 76.2% of CMI-Pref and 72.9% of Music
  Arena, but on 54.6% of the newer votes. **[S]** The other TuneJury file, `tunejury.pt`, is CC BY-NC 4.0.
- Its card warns that the training data "includes non-commercial sources" and says "check those terms before commercial
  use". The repository's `LICENSE` file names only CC BY-NC 4.0. The card names Apache-2.0 for this file.
- **Humaneness Music EARS** marks hiss and clipping in 3 s windows. Its music ranking was checked against Gemini's
  opinion on 90 pairs, not against people. **[S]** The licence shuts out makers of large restricted AI models. We are not one. **[I]**
- **SongEval, SongBench, CMI-RM, MuQ and MERT are non-commercial.** SongEval: "for non-commercial purposes, with
  attribution". SongBench: "Commercial use is prohibited". `MuQ-Eval` has MIT code, but it runs on MuQ.
- SongEval also scores how catchy a tune is. For background music that can point the wrong way. **[I]**

## 4. How to rank 20 songs

### 4.1 What each way costs and risks **[I]**

| Way                                        |   Calls for 20 songs | For                               | Against                                                    |
| ------------------------------------------ | -------------------: | --------------------------------- | ---------------------------------------------------------- |
| All in one prompt                          |                    1 | cheap                             | does not fit MOSS-Music, and accuracy falls with each clip |
| One by one, odds of "yes" to set questions | 20 for each question | finer than a mark, no order bias  | the odds are not calibrated                                |
| Every pair, both orders                    |                  380 | the strongest use of a weak judge | slowest                                                    |
| Every pair of the best 10, both orders     |                   90 | near the same result at the top   | depends on the first cut                                   |

For text, pointwise ranking "lag[s] behind pairwise and listwise methods"
([RankSteer, EMNLP 2026](https://aclanthology.org/2026.findings-emnlp.1189.pdf)). **[S]** For music this is untested.

### 4.2 The way I would build it **[I]**

1. **Measure first, without a model.** Loudness, clipping, silence, stereo width, energy above 8 kHz, tempo and key.
   Drop broken songs. The talking models cannot hear most of this.
2. **Score each song.** Audiobox for production quality. CLAP2 for fit, against three or four full sentences that describe
   the wanted sound. Use 30 s windows and take the mean, and keep the worst window too.
3. **Ask MOSS-Music about each song alone.** Turn the theme into five or six yes or no questions. For example: "Could this
   play under speech without drawing attention?", "Is there a singer?", "Does it stay calm to the end?" Read the odds of
   "yes" against "no" from the first token. Ask no reason yet.
4. **Keep the best 10** by the mean rank of steps 2 and 3. Always keep any song that one of them puts in its first three.
5. **Compare those 10 in pairs.** Give the theme, song A, song B, and ask for one letter. Read the odds of A and B. Do it
   again with the songs swapped, and take the mean. If the swap changes the answer, count a tie.
6. **Fit a Bradley-Terry model** to the 45 results, with ties as half a win. It gives one strength for each song and shows
   which neighbours cannot be told apart. Show those as equal.
7. **Ask for the reasons last,** for the songs shown to the person. Ask what fits, what does not, and one change to the
   prompt. Give it the measured tempo and key, so that it does not invent them.
8. **Check the words** against step 1 before they reach the next round. Pass on claims about mood, instruments and
   density. Drop claims about tempo, key and stereo.

Two songs of 3 minutes make about 5,000 tokens a comparison. **[C]** Cutting each song to its first 2 minutes saves a
third. On songs over 2 minutes, CMI-RM did about as well on the first 120 s as on ten-second pieces of the whole. **[S]**

### 4.3 What an agreement of 70% buys **[C]**

100,000 simulated sets of 20 songs. The judge's error is fixed for each song, as a real bias would be, so asking again does
not help. Scores are drawn from a normal distribution, which is an assumption.

|          Agreement on pairs | Rank correlation (Kendall) | True best is first | in the first 3 | in the first 5 | in the first 8 |
| --------------------------: | -------------------------: | -----------------: | -------------: | -------------: | -------------: |
| 60% (Qwen3-Omni on quality) |                       0.20 |                13% |            32% |            46% |            63% |
|      70% (the good scorers) |                       0.40 |                27% |            54% |            70% |            84% |
|                         80% |                       0.60 |                46% |            77% |            89% |            97% |

So the person should hear about eight of the 20, not one. That still cuts his listening by more than half.

### 4.4 Test it on our own ears first

- The public numbers average many tastes. The choices of the studio's own person are the only true test. **[I]**
- Let him choose in 100 pairs of ACE songs with a theme. The result is good to about 9 points either way. **[C]** That
  tells a useful judge from a coin, not two good judges from each other.
- Let him judge 20 of those pairs twice. How often he agrees with himself is the ceiling.
- Compare Audiobox, CLAP2, TuneJury B2S and MOSS-Music on the same pairs. Keep one only if it beats 60%.
- Later, fit a small head on CLAP2 from his choices, as TuneJury did with 17,500 pairs. How few would do is unknown.

## 5. Shortlist, in order

1. **`OpenMOSS-Team/MOSS-Music-8B-Instruct`**, for the words, the yes or no questions and the pairs. Whole songs,
   Apache-2.0, about 12 GB at 8 bits, the best open scores on music. Weak points: no published test as a judge, and an
   open question about its code licence.
2. **`facebook/audiobox-aesthetics`**, for production quality. It agrees with people on 67.5% and 73.8% of pairs, more than
   Qwen3-Omni on both sets. It is tiny, and CC BY 4.0 allows commercial use with credit.
3. **`laion/clap2-large-audioxl-s1B`**, for fit to the described sound. Apache-2.0. The older CLAP reached 67.2% on fit,
   close to two people at 69.1%. CLAP2 itself has no such test, so run `laion/larger_clap_music` beside it.
4. **`TuneJury/tunejury`, file B2S only**, as one more vote in step 2. It learnt from human choices and reads the prompt.
   Fourth because it falls to 54.6% on newer music, and because of its training data.
5. **`Qwen/Qwen3-Omni-30B-A3B-Instruct` as GGUF Q4**, as a second opinion on fit. It ties with CLAP and Gemini 3 Pro there,
   and beats MOSS-Music at naming a use. It runs in stock llama.cpp. It is fifth because 19.9 GB does not fit in 16 GB.
6. **`ACE-Music/acestep-captioner`**, to turn a liked song back into words that ACE knows. MIT, 6.9 GiB measured. It does
   not judge.

Start with 1, 2 and 3. They fit together in 16 GB **[C]** and carry no non-commercial terms.

## 6. What I could not verify

- Whether **MOSS-Music agrees with people** when it compares two songs in one prompt. The code allows it, no paper tests it.
- Its **memory and speed on a 4090**. I ran no model. The memory figures are worked out from file sizes.
- Whether any judge can tell **"atmosphere" from "a hit"**. I found no benchmark on game music or on use in the background.
- How any scorer does on **ACE Music V1 Flash**. I found no such test.
- The **licence of the MOSS-Music code** on GitHub, and what the use of Music Flamingo's captions means. Both questions
  stand open with the makers.
- Which CLAP file the CMI paper calls "music". It names a paper, not a Hugging Face id.
- Whether training on non-commercial data (SongEval, for TuneJury) binds someone who only uses the weights.
- The MIREX results on the official site (its certificate has expired), and LAMAR-Bench beyond its abstract.
- Whether GaMMA's weights exist elsewhere, and whether a model without an audio tag on Hugging Face was missed.
