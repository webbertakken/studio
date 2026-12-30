# Models that score audio with numbers

Research date: 30 December 2026.
Scope: models that return a number for a sound or a song. Models that answer in words are left to the other reports.

How to read the claims:

- **[S]** a source says it, and the link is beside it.
- **[C]** read in the code, the configuration or the Hugging Face API today.
- **[I]** inferred by the author of this report.
- SRCC is rank correlation with human ratings, LCC is linear correlation. 1.0 is perfect, 0 is chance.
- No model was run for this report.

## 1. The answer

**For 40 to 60 sound effects**, use three cheap scores and drop only the bottom half:

1. Plain signal checks, without a model: silence, clipping, late start, cut tail, energy above 8 kHz.
2. PAM for quality. It runs on Microsoft CLAP 2023, and the same model also gives a first relevance score.
3. LAION CLAP2 for relevance to a caption, as a second opinion that hears up to 16 kHz.

Audiobox Aesthetics is a fourth score, used only as a veto on very low values.

**For about 20 songs**, do not filter hard.
Use the TuneJury heads that run on LAION CLAP2 as a starting order, and drop at most the worst quarter.
Let the audio language model hear the rest.

**Four warnings decide how far to trust any of this:**

- The best licensed scores reach about 0.45 to 0.61 on sounds. That separates bad from good, not good from best.
- CLAP scores look inflated on Stable Audio 3, our own sound generator (section 2.3).
- No source tests sounds under 1 s, and no source tests the ranking of takes from one prompt (section 2.4).
- The models that do best on instrumental music (GroovaScore, SongEval) are non-commercial.

## 2. What the evidence says

### 2.1 Sounds

The newest comparison is the CoTTAGE paper of 13 November 2026 ([arXiv 2611.17644](https://arxiv.org/html/2611.17644v1), tables 1 and 2).
All values are SRCC, for one clip at a time. [S]

| Score                             | Relevance, XACLE | Relevance, RELATE | Relevance, PAM-Audio | Quality, PAM-Audio | Quality, Clotho |
| --------------------------------- | ---------------- | ----------------- | -------------------- | ------------------ | --------------- |
| CLAPScore                         | 0.398            | 0.411             | 0.488                | 0.373              | 0.223           |
| PAM                               | -                | -                 | -                    | **0.610**          | **0.451**       |
| Audiobox, production quality (PQ) | -                | -                 | -                    | 0.363              | 0.450           |
| Audiobox, enjoyment (CE)          | -                | -                 | -                    | 0.502              | 0.340           |
| Audiobox, usefulness (CU)         | -                | -                 | -                    | 0.405              | 0.471           |
| Audiobox, complexity (PC)         | -                | -                 | -                    | 0.127              | -0.074          |
| Gemini 3.1 Pro (hosted yardstick) | 0.489            | 0.423             | 0.442                | 0.473              | 0.502           |
| CoTTAGE (words and a number)      | **0.652**        | **0.591**         | **0.663**            | 0.614              | 0.558           |

- PAM beats Gemini 3.1 Pro on one quality set (0.610 against 0.473) and trails it on the other (0.451 against 0.502).
- PAM-Audio is PAM's own test set, so 0.610 may flatter it. Clotho is the fairer number, and there Audiobox usefulness is level with PAM. [I]
- Complexity says nothing about quality. Never add it to a total. [I]

A second set, AudioEval, has 4,200 clips from 24 generators ([arXiv 2510.14570](https://arxiv.org/html/2510.14570), table 5).
It reports LCC with experts, then with non-experts. CLAP on text alignment has 0.341 and 0.386. [S]
Audiobox has 0.531 and 0.255 on enjoyment, 0.217 and 0.363 on usefulness, 0.280 and 0.306 on production quality. [S]

Audiobox does far better on natural sound than on generated sound.
Its paper gives LCC 0.728 for production quality on natural sound and 0.617 on PAM-sound ([arXiv 2502.05139](https://arxiv.org/html/2502.05139v1), tables 3 and 6). [S]
Both use raters who followed Meta's own four-axis guide. Against plain "overall quality" votes it drops to 0.355. [S]

### 2.2 Music

CMI-RewardBench compares scores on generated music ([arXiv 2603.00610](https://arxiv.org/html/2603.00610v3), table 2). [S]
PAM-music and MusicEval are SRCC. The last two columns are the share of pairs where the model picks the human's favourite, and 50% is chance.

| Score                                      | PAM-music | MusicEval | Music Arena | CMI-Pref |
| ------------------------------------------ | --------- | --------- | ----------- | -------- |
| PAM                                        | 0.610     | 0.672     | 63.1%       | 65.4%    |
| Audiobox CE                                | 0.520     | 0.660     | 64.3%       | 71.8%    |
| Audiobox CU                                | 0.470     | 0.676     | 67.8%       | 71.4%    |
| Audiobox PQ                                | 0.451     | 0.634     | 67.5%       | 73.8%    |
| SongEval                                   | **0.698** | 0.695     | **73.9%**   | 72.4%    |
| CMI-RM (trained on MusicEval and CMI-Pref) | 0.661     | 0.827     | 73.4%       | 78.2%    |
| Gemini 3 Pro (hosted yardstick)            | 0.597     | 0.602     | 68.9%       | 65.8%    |

The TuneJury card adds its own rows, with a harness that can differ by about 0.03 ([card](https://huggingface.co/TuneJury/tunejury)): [S]

| TuneJury head                  | PAM-music | MusicEval | Music Arena | CMI-Pref | New battles, Feb to Mar 2026 |
| ------------------------------ | --------- | --------- | ----------- | -------- | ---------------------------- |
| B1L, CLAP2-L, audio only       | 0.708     | 0.733     | 68.6%       | 75.0%    | **55.3%**                    |
| B2S, CLAP2-S, audio and prompt | 0.612     | 0.595     | 72.9%       | 76.2%    | **54.6%**                    |

The last column matters most to us. On generators newer than its training data, the head is barely better than a coin.
ACE Music V1 Flash is newer still, so expect the low number. [I]

An outside referee tested on fresh data: MIREX 2026 ([results](https://www.music-ir.org/mirex/wiki/2026:Music_Evaluation_via_CMI-RewardBench_Results)). [S]

| System                    | Core set | Instrumental set |
| ------------------------- | -------- | ---------------- |
| CloudEar-overall (winner) | 73.9%    | 72.6%            |
| SongEval, average         | 72.7%    | 72.0%            |
| SongBench, average        | 69.1%    | 72.6%            |
| CMI-RM                    | 65.9%    | 69.2%            |
| TuneJury (head not named) | 64.3%    | 66.0%            |
| Always choose B           | 59.0%    | 56.1%            |

**Text to music fit** is weaker than quality ([arXiv 2603.00610](https://arxiv.org/html/2603.00610v3), table 3). [S]

| Score                          | PAM-music, SRCC | CMI-Pref without reference audio |
| ------------------------------ | --------------- | -------------------------------- |
| LAION CLAP, default checkpoint | 0.452           | 62.4%                            |
| LAION CLAP, music checkpoint   | 0.288           | 70.4%                            |
| MuQ-MuLan                      | 0.474           | 66.4%                            |
| CLaMP 3                        | 0.301           | 62.8%                            |

The two test sets put the two LAION checkpoints in opposite order. Neither is a safe choice from these data. [I]

### 2.3 CLAP and Stable Audio 3: a trap for our own generator

Stable Audio 3 was post-trained with "a CLAP loss" that pulls each output towards its prompt ([arXiv 2605.17991](https://arxiv.org/pdf/2605.17991), section on post-training). [S]
The authors used their own CLAP on latents, and LAION-CLAP for the evaluation. [S]
Their table 5 on sound effects shows the result, with 14 listeners: [S]

| Generator                       | LAION-CLAP score | Relevance by listeners, 1 to 5 |
| ------------------------------- | ---------------- | ------------------------------ |
| Stable Audio 3 small-sfx (ours) | 0.351            | 3.25 ± 1.45                    |
| Woosh Flow                      | 0.277            | 3.80 ± 1.28                    |
| Stable Audio Open small         | 0.277            | 3.55 ± 1.00                    |
| TangoFlux                       | 0.179            | 3.25 ± 1.37                    |

Our generator has nearly twice the CLAP score of TangoFlux and the same relevance to human ears.
So its takes may all score high on CLAP, and small gaps between takes may mean little. [I]
Use CLAP to throw out clear misses, never to crown a winner. [I]

### 2.4 Sounds under 1 s

No paper found gives a correlation for sounds under 1 s. What each model does with one is visible in its code:

| Model                  | A 0.3 s sound becomes                                      | Hears up to              | Channels |
| ---------------------- | ---------------------------------------------------------- | ------------------------ | -------- |
| PAM and Microsoft CLAP | about 23 copies in a row, cut at 7 s [C]                   | 8 kHz (`fmax: 8000`) [C] | mono     |
| LAION CLAP, 2023       | repeated, then padded to 10 s (`repeatpad`) [C]            | 14 kHz [C]               | mono     |
| LAION CLAP2            | itself, at native length, about 2 time steps of 160 ms [C] | 16 kHz [S]               | mono     |
| Audiobox Aesthetics    | itself plus 9.7 s of zeros, with a mask [C]                | 8 kHz (16 kHz input) [C] | mono     |
| PE-AV                  | itself, 48 kHz input [C]                                   | up to 24 kHz [I]         | mono     |

Sources: [PAM `dataset.py`](https://github.com/soham97/PAM/blob/main/dataset.py), [Microsoft configuration](https://github.com/microsoft/CLAP/blob/main/msclap/configs/config_2023.yml), [LAION configuration](https://huggingface.co/laion/larger_clap_general/blob/main/preprocessor_config.json), [OpenCLIP `naflex_audio.py`](https://github.com/mlfoundations/open_clip/blob/main/src/open_clip/audio/naflex_audio.py), [Audiobox `infer.py`](https://github.com/facebookresearch/audiobox-aesthetics/blob/main/src/audiobox_aesthetics/infer.py), [PE-AV configuration](https://huggingface.co/facebook/pe-av-large/blob/main/preprocessor_config.json).

What this means, all [I]:

- Repeating one card flick 23 times makes a rattle. PAM then judges the rattle. Also try one copy plus silence, and compare.
- PAM and Audiobox cannot hear hiss or dullness above 8 kHz. A card or a click lives partly there. A plain band-energy check must cover it.
- CLAP2 trained on clips sorted into lengths of 6.9 s and up, so very short clips are rare or padded in its training.
- Audiobox trained mostly on clips of "10-30 seconds" [S]. A 0.3 s sound is outside that range.
- Nothing here hears stereo width.

### 2.5 What a weak score is worth as a filter

A simulation of 50 takes, with normal scores and 20,000 runs, made for this report. [I]

| True correlation | Best take survives, keep 25 | Best take survives, keep 10 | At least one of the top 5 survives, keep 10 |
| ---------------- | --------------------------- | --------------------------- | ------------------------------------------- |
| 0.20             | 68%                         | 34%                         | 85%                                         |
| 0.35             | 79%                         | 48%                         | 94%                                         |
| 0.45             | 87%                         | 58%                         | 97%                                         |
| 0.60             | 95%                         | 73%                         | 99%                                         |

Expect the rows of 0.20 to 0.45, not 0.60, for two reasons:

- The published values are against the mean of many listeners. We care about one.
  Agreement is 0.32 for a single rater and 0.70 for the mean ([arXiv 2611.17644](https://arxiv.org/html/2611.17644v1), table 4, XACLE quality). [S]
  That shrinks 0.61 to about 0.41, and 0.45 to about 0.30. [I]
- The published values mix many prompts and generators. Fifty takes of one prompt differ less, which lowers the correlation further. [I]

So keep about 25 of 50. Keeping 10 loses the best take about half the time.

## 3. Models we may use commercially

Sizes and dates come from the Hugging Face API today, unless noted. "Weights in memory" is parameters times bytes, without working memory. [I]

### 3.1 PAM on Microsoft CLAP 2023

- **Id:** [`microsoft/msclap`](https://huggingface.co/microsoft/msclap), file `CLAP_weights_2023.pth`, revision of 14 October 2023. Code: [soham97/PAM](https://github.com/soham97/PAM), last change 19 July 2024.
- **What it does:** it compares a clip with "the sound is clear and clean." and "the sound is noisy and with artifacts." The score is the share of the first. [C]
- **Size:** 690 MB file, about 160M parameters. About 0.7 GB in memory. No measured VRAM found.
- **Input:** 44.1 kHz mono, windows of 7 s, longer audio is cut into windows. [C]
- **Software:** the `msclap` package 1.3.4 asks for `transformers<5` and `numpy<2`. PAM itself pins torch 1.13.1, which is too old for CUDA 12.4. Port its small scoring step to `msclap` in an environment of its own. [C, the port is I]
- **Human agreement:** sounds 0.610 and 0.451, music 0.610 and 0.672 (section 2). Relevance of Microsoft CLAP on RELATE is SRCC 0.278, against 0.280 for LAION CLAP ([arXiv 2506.23553](https://arxiv.org/html/2506.23553)). [S]
- **Sound knowledge:** 30.9 on the sound part of MAEB, the best of the licensed small models tested there (CLAP2-L has 27.9) ([arXiv 2611.11592](https://arxiv.org/html/2611.11592v1), table 2). TP-CLAP has 33.3, but its weights were not checked. [S]
- **Licence:** PAM code MIT, `msclap` code MIT, weights `ms-pl` on the card.
  The Microsoft Public License grants a "non-exclusive, worldwide, royalty-free copyright license to reproduce its contribution, prepare derivative works of its contribution, and distribute" it ([SPDX](https://spdx.org/licenses/MS-PL.html)). **Commercial use is allowed.**

### 3.2 LAION CLAP2

- **Ids:** [`laion/clap2-large-audioxl-s1B`](https://huggingface.co/laion/clap2-large-audioxl-s1B), and `medium`, `small`, `xs`, `xxs`. Published 26 October 2026, revision of 2 December 2026. Paper of November 2026: [arXiv 2611.11592](https://arxiv.org/abs/2611.11592).
- **Size:** L 340M, M 153M, S 104M parameters. In 32-bit: 1.36, 0.61 and 0.42 GB. No measured VRAM found.
- **Input:** any rate, "averages multi-channel audio to mono and resamples it to 32 kHz". Trained on at most 30 s. Longer audio "is not evaluated", so split it. [S]
- **Software:** `open_clip_torch>=4.2.1`. Version 4.3.0 is current and needs torch 2.6 or newer. [C]
- **Benchmarks:** 53.6 on MAEB-30, against 35.2 for LAION-CLAP. Music 76.2 against 68.4. **Sound only 27.9 against 28.3.** The gain is in speech and music, not in sound effects. [S]
  The card agrees: "speech and music are better covered than rare sound events". No agreement with human ratings was found. [S]
- **Prompts:** it wants full sentences such as "A cello plays a slow melody.", without bare labels or negations. [S]
  So describe the sound, not its job: "A single playing card slaps softly onto felt." Leave out "heard 60 times a match". [I]
- **Licence:** the card says "Apache 2.0." The code is MIT. **Commercial use is allowed.**

### 3.3 TuneJury heads on CLAP2, for music

- **Id:** [`TuneJury/tunejury`](https://huggingface.co/TuneJury/tunejury), revision of 13 November 2026. Files `B1L_clap2_large_audio_only.pt`, `B1S_...` and `B2S_clap2_small_audio_text.pt`.
- **Size:** 1.2M to 1.7M parameters on top of CLAP2. "On a 2-thread CPU, scoring 30 s of audio takes about 2.3 s with CLAP2-L" ([notes](https://huggingface.co/spaces/TuneJury/tune-jury/blob/main/CLAP2_ONLY.md)). It needs no GPU. [S]
- **Input:** mono, windows of 30 s, the first 120 s only. A longer song needs our own windows. [S]
- **Scope:** "trained and evaluated on instrumental music", on about 17,500 human choices between two clips. That fits our songs, and rules out sound effects. [S]
- **Small gaps are noise.** With the main head, a gap under 0.13 picked the human favourite 46% of the time, and a gap over 2.64 did so 97% of the time ([arXiv 2606.17006](https://arxiv.org/html/2606.17006), table 6). Treat close scores as ties. [S, last step I]
- **Licence, with care:**
  - The B1L, B1S and B2S heads "are released under Apache-2.0", and so is CLAP2. **Commercial use is allowed.**
  - The main file `tunejury.pt` is **non-commercial** (CC-BY-NC 4.0), and so is the code in the GitHub repository. Use the standalone script `clap2_only.py`, which is Apache-2.0.
  - The card warns: "The training data includes non-commercial sources [...] so check those terms before commercial use." This is an open legal question, small for private scoring but not zero. [I]

### 3.4 Audiobox Aesthetics

- **Id:** [`facebook/audiobox-aesthetics`](https://huggingface.co/facebook/audiobox-aesthetics), revision of 4 March 2025. No official successor was found.
- **Size:** 104M parameters, 0.42 GB in 32-bit. No measured VRAM found.
- **Input:** 16 kHz mono, windows of 10 s, averaged over any length. [C]
- **Software:** `audiobox_aesthetics` 0.0.4, torch 2.2 or newer, no `transformers`. [C]
- **Output:** production quality, complexity, enjoyment and usefulness, each from 1 to 10.
  Agreement with people is 0.34 to 0.50 on sounds and 0.45 to 0.68 on music, without complexity (section 2).
- **Known bias:** LAION writes that such general models "routinely rank soft vocals, mellow acoustic pop, gentle ballads, and smooth ambient music higher" than harsh styles ([card](https://huggingface.co/laion/clap2m-497-subgenre-aesthetics)). LAION offers an alternative, in section 3.5. [S]
- **Licence:** "The majority of audiobox-aesthetics is licensed under CC-BY 4.0", with parts of the code under MIT. CC-BY allows use "for any purpose, even commercially", with credit when we share the material. **Commercial use is allowed.**

### 3.5 LAION's music heads on CLAP2-M

- **Ids:** [`laion/clap2m-497-subgenre-aesthetics`](https://huggingface.co/laion/clap2m-497-subgenre-aesthetics), [`laion/clap2m-music-emotion40-arousal-valence`](https://huggingface.co/laion/clap2m-music-emotion40-arousal-valence), [`laion/clap2m-audiobox-aesthetics-distilled`](https://huggingface.co/laion/clap2m-audiobox-aesthetics-distilled). Revisions of 17 December 2026.
- **Why they are interesting:** one scores a song "from the perspective of a genuine fan" of each of 497 styles. The list has `ambient`, `film_soundtrack`, `celtic`, `drone`, `new_age` and `lo_fi`, but nothing named after games. [C]
  The other gives arousal, valence and 40 emotions, such as awe, contemplation and triumph. This is the closest thing to "does it fit the setting" in numbers. [I]
- **Size:** CLAP2-M plus 393 MB, 7 MB and 1.5 MB. One pass feeds all heads. LAION states about 600 clips per second on an RTX 3090 for the suite. [S]
- **Numbers:** median 0.70 for the style heads, 0.852 for arousal, 0.770 for valence, 0.908 for the Audiobox copy. [S]
- **The catch:** the labels come from "an in-house music dataset", and the cards do not say who or what gave the labels. The Audiobox copy is measured against Audiobox, not against people. The downloads counter reads 0. Treat all three as unproven, and keep them away from sound effects.
- **Licence:** CC-BY 4.0, on an Apache-2.0 base. **Commercial use is allowed.**

### 3.6 Meta Perception Encoder, audio line

- **Ids:** [`facebook/pe-av-small`](https://huggingface.co/facebook/pe-av-small), `-base`, `-large`, revisions of 29 January 2026. [`facebook/pe-a-frame-large`](https://huggingface.co/facebook/pe-a-frame-large) and its smaller versions, revisions of 23 December 2025.
- **Size:** 0.85B, 1.03B and 2.23B parameters, so 3.4, 4.1 and 8.9 GB in 32-bit, half in 16-bit. PE-A-Frame has 0.44B, 0.56B and 1.46B. The PE-AV figures include the video part. [C, memory I]
- **Input:** 48 kHz. Trained on clips of up to 30 s. [C, S]
- **Software:** `transformers` 5, or Meta's `perception_models`. The files were written by version 5.0.1.dev0, and 5.27.1 is current. [C]
- **Benchmark:** with the large model, 45.8% of AudioCaps captions find their clip first ([arXiv 2512.19687](https://arxiv.org/html/2512.19687), table 3). Training included about 107M captions of sound effects. [S]
  No agreement with human ratings was found.
- **PE-A-Frame** gives one value per 40 ms for a text. It can say when an event happens. It might show a second, unwanted hit. [S, last sentence I]
- **Licence:** "This model is released under the Apache 2.0 license." **Commercial use is allowed.**

### 3.7 Older or weaker, also allowed

| Model                                                                                            | Licence    | Why it is not on the shortlist                                              |
| ------------------------------------------------------------------------------------------------ | ---------- | --------------------------------------------------------------------------- |
| [`laion/larger_clap_general`](https://huggingface.co/laion/larger_clap_general), 31 October 2023 | Apache-2.0 | A fair spare for sounds: MAEB sound 29.6. Hears to 14 kHz, windows of 10 s. |
| [`mispeech/GLAP`](https://huggingface.co/mispeech/GLAP), 25 March 2026                           | Apache-2.0 | 855M parameters, MAEB sound only 23.4.                                      |
| [`sander-wood/clamp3`](https://huggingface.co/sander-wood/clamp3), 24 February 2025              | MIT        | Weak on fit, SRCC 0.301.                                                    |
| [`WuqnEl/MuseCritic`](https://huggingface.co/WuqnEl/MuseCritic), 12 August 2026                  | Apache-2.0 | 18 GB of weights, writes words, and failed on MIREX.                        |

## 4. Models we may not use, or not safely

Creative Commons defines NonCommercial as "not primarily intended for or directed towards commercial advantage or monetary compensation" ([text](https://creativecommons.org/licenses/by-nc/4.0/legalcode.txt)). Picking assets for a game we sell is directed at commercial advantage. [I]

| Model                                                                                                                                        | Licence, quoted                                                                                                                 | What we lose                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| [`inclusionAI/GroovaScore`](https://huggingface.co/inclusionAI/GroovaScore), 17 December 2026                                                | "non-commercial academic research only. Commercial use and production deployment are prohibited."                               | The only one with a head for AI-made instrumentals: SRCC 0.885 on its own data, and 0.943 between 6 generators on new data. |
| [SongEval](https://github.com/ASLP-lab/SongEval), 8 April 2026                                                                               | README: "CC BY-NC-SA 4.0 [...] for non-commercial purposes". The LICENSE file says Apache 2.0. It loads MuQ, which is CC-BY-NC. | Best open score on MIREX, though it trained on songs with vocals only.                                                      |
| [SongBench](https://github.com/Tencent/SongBench)                                                                                            | "Commercial use is prohibited". Its badge says MIT.                                                                             | Seven axes, such as mixing and arrangement.                                                                                 |
| [`OpenMuQ/MuQ-MuLan-large`](https://huggingface.co/OpenMuQ/MuQ-MuLan-large), 21 August 2025                                                  | Weights "released under the CC-BY-NC 4.0 license"                                                                               | Music and text fit, SRCC 0.474.                                                                                             |
| [`zhudi2825/MuQ-Eval-A1`](https://huggingface.co/zhudi2825/MuQ-Eval-A1), 4 November 2026                                                     | Head MIT, but it needs MuQ (CC-BY-NC)                                                                                           | SRCC 0.838 on its own data, "~3 GB" VRAM.                                                                                   |
| [`HaiwenXia/CMI-RM`](https://huggingface.co/HaiwenXia/CMI-RM), 28 February 2026                                                              | `cc-by-nc-4.0`                                                                                                                  | Reads lyrics and reference audio.                                                                                           |
| [M2D-CLAP](https://github.com/nttcslab/m2d)                                                                                                  | "internally for the non-commercial purposes of testing, analyzing, and evaluating"                                              | The backbone of many XACLE entries.                                                                                         |
| [SonicCLAP-AR and -MOS](https://github.com/SonyResearch/Woosh/releases), 10 September 2026                                                   | "released under the CC-BY-NC license"                                                                                           | The best on professional sound libraries: 43.2% against 34.8% for LAION CLAP (recall at 10).                                |
| [`sarulab-speech/human-clap-wsce-mae`](https://huggingface.co/sarulab-speech/human-clap-wsce-mae), 20 October 2025                           | No card and no licence, so no permission                                                                                        | Tuned on human ratings: SRCC 0.457 against 0.280.                                                                           |
| [MoEScore](https://github.com/S-Orion/MOESCORE), first in XACLE, and [`xacle-tmu-2026`](https://huggingface.co/Atotti/xacle-tmu-2026), third | The first states none, and its weights are a "Future release". The second is `CC-BY-NC-4.0`.                                    | SRCC 0.640 and 0.632 on XACLE.                                                                                              |
| [`facebook/sam-audio-judge`](https://huggingface.co/facebook/sam-audio-judge)                                                                | "SAM License", access on request                                                                                                | It judges separation, and needs the original mix. Wrong task.                                                               |

SonicCLAP-MOS is not a quality judge. It was chosen for its agreement with human votes on **captions**, a correlation of 0.32 ([arXiv 2609.02343](https://arxiv.org/html/2609.02343v1)). [S]
Speech quality models (DNSMOS, SQUIM, UTMOS) were left out. They train on speech, and no source found reports them on sound effects. [I]

### Two scorers that are audio language models

They return a number, but they are too heavy for a first filter. The other reports should weigh them.

- [`AutoAudioReasoningMOS/CoTTAGE`](https://huggingface.co/AutoAudioReasoningMOS/CoTTAGE), 13 November 2026. It gives a reason and a score from 1 to 5, for relevance and for quality. It is the best on sounds in section 2.1. The files are 22 GB, so it needs compression to fit 16 GB. The card states no licence. Ask the authors.
- `DistQwen3` in [`ttakano398/sa-moe-xacle2027`](https://huggingface.co/ttakano398/sa-moe-xacle2027), 4 December 2026. SRCC 0.730 on the XACLE development test. The file is Apache-2.0, and the rest of that repository is non-commercial. It sits on Qwen3-Omni-30B, which is about 15 GB at 4 bits before working memory. [I for the size]

## 5. Challenges and reward models

**Challenges**

- **XACLE 2026** (sound and text fit): 16 of 18 teams beat the baseline ([IEEE](https://ieeexplore.ieee.org/document/11464875)). The best score is 0.6402. All its generators were in the training data. XACLE 2027 tests on unseen ones ([site](https://xacle.org/2027/)). [S]
- **AudioMOS 2025** (music, and Audiobox axes): the winner on music beat the CLAP baseline by 20.8% on quality and 30.4% on fit ([arXiv 2509.01336](https://arxiv.org/html/2509.01336)). The 2026 edition returned to speech only ([arXiv 2609.13792](https://arxiv.org/html/2609.13792)). [S]
- **ICASSP 2026 song aesthetics**: built on SongEval, so on songs with vocals ([arXiv 2601.07237](https://arxiv.org/abs/2601.07237)). [S]
- **MIREX 2026**: see section 2.2. It has an instrumental part. No DCASE 2026 task on judging generated sound was found.

**Reward models**

- Generators for sounds are mostly tuned with CLAP. TangoFlux ranks its own outputs by CLAP ([arXiv 2412.21037](https://arxiv.org/abs/2412.21037)), and Stable Audio 3 uses a CLAP loss. [S] That is why CLAP says less about their outputs. [I]
- For music, TuneJury served as a training signal and to pick samples in a 2026 challenge entry ([arXiv 2606.21670](https://arxiv.org/pdf/2606.21670v1)). [S]
- Audio-Reward-R1 (EMNLP 2026) compares two sounds and explains its choice ([paper](https://aclanthology.org/2026.emnlp-main.144/)). It answers in words. Its weights and licence were not checked, nor were those of BATON and T2A-Feedback, two older reward models for sounds.

**A warning on music rewards:** SongEval overrates pop.
In pairs of pop against jazz it chose pop 61.5% of the time, and people did so 46.2% of the time ([arXiv 2607.13903](https://arxiv.org/html/2607.13903), table 2, CMI-Pref). [S]
We want atmosphere, not a hit single, so this bias works against us. TuneJury trained partly on SongEval data and may share it. [I]

## 6. The filter I would build

**Sounds, 50 takes to about 25.** All steps are [I].

1. Reject on facts: silent, clipped, starts late, cut off at the end, empty above 8 kHz where the sound should be bright.
2. Trim silence, and match loudness, so that no score rewards volume.
3. Write 3 short captions of the sound itself, and 3 of likely mistakes ("a rustling plastic bag").
4. Score each take: PAM once as shipped and once with a single copy plus silence, CLAP2-L, and Microsoft CLAP.
   For both CLAPs, take the mean over the good captions minus the mean over the mistakes.
5. Turn each score into a rank within the batch. Average the ranks, with quality and fit at equal weight. Drop the lower half.
6. Also drop a take whose Audiobox production quality is among the lowest 10%.
7. Use CLAP2 embeddings to remove near-copies, so that the language model hears variety.

**Music, 20 songs to about 15.**

1. The same checks on facts.
2. Score windows of 30 s over the whole song with TuneJury B1L. Keep the mean and the lowest window. A low window can point to a bad passage.
3. Score fit with TuneJury B2S and CLAP2-L against a caption of theme and setting.
4. Log arousal, valence and the style head that suits the setting. Show them, but give them no weight yet.
5. Drop at most 5 songs, and treat close scores as ties.

**Test it before trusting it.** Take 2 or 3 old batches with the operator's own picks. Measure for each score how often his picks survive the cut.
Any score that does no better than chance goes out. Later, train a small head of our own on CLAP2 embeddings with his choices. That avoids every licence problem in section 4.

## 7. Shortlist, in order

| #   | Model                                        | Job                                     | Reason                                                                                                                                                               |
| --- | -------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | PAM on `microsoft/msclap` 2023               | Sound quality, first look at fit        | Best licensed agreement with people on one sound quality set (0.610), level with Audiobox on the other (0.451). One 0.7 GB model gives two scores. Deaf above 8 kHz. |
| 2   | `laion/clap2-large-audioxl-s1B`              | Fit of sound or song to a caption       | Newest open encoder, Apache-2.0, takes short clips at their own length, hears to 16 kHz. No human correlation published.                                             |
| 3   | TuneJury `B1L` and `B2S`                     | Order of songs                          | The best licensed music preference scores, trained on human choices and aimed at instrumentals. Weak on new generators, 55%.                                         |
| 4   | `facebook/audiobox-aesthetics`               | Veto on poor production, both kinds     | The most tested model, and light. Mediocre on generated sounds.                                                                                                      |
| 5   | LAION `clap2m` style and emotion heads       | Setting and mood of songs               | Free once CLAP2-M is loaded. The only numbers for mood. The origin of the labels is unknown.                                                                         |
| 6   | `facebook/pe-av-small` or `pe-a-frame-small` | Second opinion on fit, timing of events | 48 kHz input, Apache-2.0. Try it if numbers 1 and 2 disagree often.                                                                                                  |

Numbers 1 to 5 together hold about 4 GB of weights in 32-bit, so they fit beside other work on every machine we have. [I]
Number 1 needs its own Python environment, because `msclap` refuses `transformers` 5.

## 8. What could not be verified

- How any of these scores behaves on sounds under 1 s. Section 2.4 comes from reading code, not from listening tests.
- How well any score ranks takes from one prompt and one generator. No source reports it.
- Any agreement with human ratings for CLAP2, PE-AV or PE-A-Frame.
- Measured VRAM. Only MuQ-Eval states a figure. The rest is worked out from parameters.
- Which CLAP checkpoint the CoTTAGE paper used, and who labelled the data behind LAION's `clap2m` heads.
- Which TuneJury head MIREX tested. The CLAP2 heads have no outside test.
- Whether non-commercial training data limits commercial use of the Apache-2.0 TuneJury heads. That is a question for a lawyer.
- Whether the MIREX winners (CloudEar, "first_submission") release weights. The full XACLE table with scores did not load either.
- Whether PAM gives the same numbers on current torch.
- Any score on ACE Music V1 Flash, or on loops, stingers and interface sounds.
