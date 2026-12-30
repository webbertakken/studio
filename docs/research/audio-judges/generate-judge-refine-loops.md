# Loops in which a generator makes, a judge listens and a writer rewrites

Research of 30 December 2026. The angle is the process: how many takes, how many rounds, how to keep results different,
how judges fail, and how to learn one person's taste.

**[S]** marks what a source says. **[C]** marks what I computed for this report. **[I]** marks what I infer, unmeasured.

## The answer in short

1. Most of the gain comes from making several takes and choosing well. Feedback rounds add less, and mostly at once. In
   the best music study, nine takes with a chooser gave +4.1 points. A better brief gave +1.5 more. Feedback rounds and
   their memory gave +2.1 more. [S] [MIRA](https://arxiv.org/abs/2610.10355), table 3, ACE-Step v1.5 Turbo.
2. Two rounds of rewriting are a sensible default, three the most. [I] One take plus one round of two rewrites gave 6.6
   points. Nine takes over three rounds gave 8.7. [S] MIRA, table 2.
3. Ask small yes/no questions and read the probability of "yes". Never ask for a mark out of ten. On generated sounds
   this lifted one 7B model from chance (51%) to 76%. [S]
   [AnyAudio-Judge](https://aclanthology.org/2026.emnlp-main.1249/), table 2.
4. A good open judge picks the better of two songs about 73% of the time. [S] MIRA, table 1. At that level a list of 5
   out of 20 holds the truly best song in 76% of cases, and a list of 8 in 89%. [C] So show five, with three behind.
5. Different prompts give different results. Different seeds alone often do not. Choose the final ten as a set.
6. Ten to twenty comparisons already teach something about one person's taste. The curve flattens after 20 to 60. [S]
7. The judge that scored best on music, Music Flamingo, may not be used by us. Its licence allows academic use only.

I found no paper that measures rounds against takes for short sound effects. That part is carried over from music,
speech and pictures.

## 1. Who has built such loops

| Work                                                                               | What loops                            | Judge                                  | Evidence                                               | Code                                                              |
| ---------------------------------------------------------------------------------- | ------------------------------------- | -------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------- |
| [MIRA](https://arxiv.org/abs/2610.10355), Oct 2026, music                          | prompt only, generator is a black box | Music Flamingo, yes/no per requirement | automatic scores, plus 400 clips rated blind by people | [open](https://github.com/mirareview/MIRA), no licence file found |
| [AudioGenie](https://arxiv.org/abs/2505.22053), ACM MM 2025, sounds, speech, music | plan, model choice, prompt, retry     | a "supervisor" team                    | ablation on automatic scores only                      | [repository](https://github.com/ryysayhi/AudioGenie)              |
| [Listen, Critique, Refine](https://arxiv.org/abs/2609.24163), Sep 2026, speech     | one critique, one second take         | the generator itself, after training   | automatic scores and a listening test                  | not checked                                                       |
| [TuneJury](https://arxiv.org/abs/2606.17006), Jun 2026, music                      | choice among takes                    | small head on frozen embeddings        | human votes, best of 1 to 32                           | [open](https://github.com/yonghyunk1m/TuneJury)                   |
| [Iterative Refinement](https://arxiv.org/abs/2601.15286), Jan 2026, pictures       | picture editing under a critic        | a vision model                         | budget table, people preferred it 58.7% to 41.3%       | project page                                                      |
| [APPO](https://arxiv.org/abs/2602.13131), CHI 2026, pictures                       | prompts, led by one person's picks    | the person                             | user study and simulation                              | not checked                                                       |

MIRA is the closest to our case, and its details are worth copying [S]:

- It turns the request into fixed requirements before the first take. MuRA-Bench has about 16 per request (1,566 for 100
  requests).
- With nine takes it spends 1 on the first, 3 on exploring, up to 4 on two chosen parents, and 1 on a last repair. That
  is three rounds. With three takes it spends 1 and 2, which is one round.
- It keeps two parents: the best on average, and the best on its weakest quarter of requirements.
- A requirement under 0.60 is a fault to repair. A change of 0.03 or less counts as no change.
- It keeps the generator's seed fixed on ACE-Step while the prompt changes. So a change in score comes from the words.
- Each branch remembers which words helped, which hurt, and what must be preserved. Branches do not see each other.
- The winner is the best of all takes, never simply the last one.

## 2. How many rounds, and takes against rewrites

### Music

MIRA on ACE-Step v1.5 Turbo. The score is the mean probability that a requirement is met, times 100. [S]

| Setting, 20 requests                  | Takes | Score | Added |
| ------------------------------------- | ----: | ----: | ----: |
| One take                              |     1 |  75.9 |       |
| Best of nine, same prompt             |     9 |  80.0 |  +4.1 |
| Better brief first, then best of nine |     9 |  81.5 |  +1.5 |
| The same, with rewrites from feedback |     9 |  82.6 |  +1.1 |
| The same, with memory of what helped  |     9 |  83.6 |  +1.0 |

| Setting, 100 requests | ACE-Step | SongGeneration2 | YuE2-3B |
| --------------------- | -------: | --------------: | ------: |
| One take              |     67.6 |            60.5 |    76.5 |
| MIRA, 3 takes         |     74.2 |            66.2 |    80.5 |
| MIRA, 9 takes         |     76.3 |            72.0 |    82.1 |

- Three takes give 50% to 76% of the gain of nine. [C] The weakest generator gained most from more takes.
- One model both steered and marked, though against separate expert requirements. Two other judges confirmed the
  direction. The authors say taste and sound quality are "outside their scope".

Best of N, with a chooser and no rewriting:

- People saw "limited differences" between best of 3 and best of 10 for Stable Audio Open Small. For MusicGen Small the
  gains were larger. Real recordings still won against all of them. [S]
  [CMI-RewardBench](https://arxiv.org/abs/2603.00610), section 4.3.
- TuneJury's own score rose up to 32 takes, but each doubling gave less: +0.18 to +0.29 from 4 to 8, and +0.06 to +0.14
  from 16 to 32. That is the chooser marking its own choice, so it flatters. [S]

### Sounds and speech

- Choosing by CLAP alone raised CLAP by 10.8% and quality by 1.4%. Choosing by quality alone raised quality by about 10%
  and CLAP by 3%. Both together raised them by 9.2% and 8.4%. [S] [SCORE](https://arxiv.org/abs/2509.19831).
- AudioGenie without its retry loop fell from 7.92 to 7.45 in production quality and from 6.64 to 5.97 in enjoyment.
  Both are Audiobox scores of 0 to 10, without human ratings. [S]
- One critique and second take beat a single take by 2.6%, after training for it. [S] Listen, Critique, Refine.

### Pictures

| Budget 16, hardest prompts | Solved |
| -------------------------- | -----: |
| 16 takes, no rewriting     |  52.1% |
| 4 takes, 4 rounds          |  66.3% |
| 2 takes, 8 rounds          |  69.6% |
| 1 take, 16 rounds          |  69.2% |

- [S] Iterative Refinement, table 4. Here rounds clearly win.
- [I] It transfers only in part. A picture editor repairs one fault and keeps the rest. A new prompt for a sound starts
  again from noise and can lose what was good. Our nearest equal is a varied sound: the take in hand plus new words.
- Without a step that explores or a step that aligns, prompt search stuck after 6 to 8 rounds. Two known optimisers
  peaked after about 5. People were satisfied after fewer than 4 rounds on average. [S] APPO, sections 4.4 and 5.
- Long loops can spoil the prompt: "accumulated edits bloat the prompt with redundant and contradictory rules". [S]
  [StePO](https://arxiv.org/abs/2612.41747), on one of 55,000 characters. So write a fresh whole prompt each round.

### More takes, or a better judge?

[C] I simulated a judge whose errors are random, with true quality spread as a bell curve. The numbers are the mean true
quality of the ten chosen, in standard deviations above an average take.

| Judge picks the better of two | 10 of 30 | 10 of 60 | 10 of 100 | 10 of 200 |
| ----------------------------- | -------: | -------: | --------: | --------: |
| 60%                           |     0.33 |     0.45 |      0.53 |      0.63 |
| 70%                           |     0.62 |     0.86 |      1.02 |      1.20 |
| 78%                           |     0.81 |     1.14 |      1.33 |      1.57 |

- A 78% judge with 30 takes beats a 60% judge with 200.
- From 30 to about 70 takes is worth it. Beyond 100, work on the judge instead.
- This is the best case. A judge with a systematic love of the wrong thing gets worse with more takes.

## 3. Ten different results, not ten copies

- **Fast generators can collapse.** One accelerated sound model scored 2.7 of 5 for variety among people, another 4.4,
  with the same base. [S] [ARC](https://arxiv.org/abs/2505.08175), table 1.
- **There is a simple measure.** The mean CLAP distance between takes of one prompt ordered the systems as the listeners
  did (0.26 against 0.41), "completely aligned with the results of the listening test". [S] The same.
- Stable Audio 3 also uses adversarial post-training. Its [report](https://arxiv.org/abs/2605.17991) gives no variety
  per prompt that I could find. We must measure our own.
- **Vary the words along named axes.** On Qwen-Image, a language model that wrote four prompts along one named axis got
  2.2 times the variety of four seeds, before any training. Alignment fell 3.3%. Choosing a varied set from 128 takes of
  one prompt got 1.4 times. [S] [T-DIG](https://arxiv.org/abs/2610.29003), table 1. Pictures, and other generators
  gained less (1.4 times on SD3.5).
- **Choose the set, not ten winners.** Score each take, and subtract its likeness to what is already chosen. People
  preferred such sets over particle guidance for variety (81%) and for quality (79%) on FLUX.1 Dev. [S] [Scaling Group
  Inference](https://arxiv.org/abs/2508.15773), table 1.
- **MMR is enough.** MMR takes the next best item minus its likeness to the nearest chosen one. A DPP scores the whole
  set by a determinant. In a small text test both covered 6 of 6 topics where
  plain ranking covered 2. [S]
  [Tutorial](https://aifrontierpost.com/articles/determinantal-point-process-diverse-context-selection-from-scratch-measured-tutorial/),
  weak evidence. I found no comparison on audio.
- **Clustering needs care.** CLAP2 scores 3% to 10% on its benchmark's clustering tasks. [S]
  [CLAP2](https://arxiv.org/abs/2611.11592). So use nearest-neighbour distance and a cap per prompt, not clusters. [I]

## 4. How judges fail, and what was measured against it

| Failure                        | Measured                                                                                                                                   | Counter-measure                                            | Measured effect                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Says yes to everything         | Qwen2-Audio rejected only 27% of sounds that were absent ([TAD](https://arxiv.org/abs/2609.07286), random split)                           | subtract the answer it gives on silence                    | 86% rejected, accuracy 59% to 84%. On look-alike sounds accuracy stayed at 47% |
| Strongest for sound effects    | affirmative bias is "most pronounced in environmental sound tasks" ([HalluAudio](https://arxiv.org/abs/2604.19300))                        | negative controls: questions whose right answer is no      | a diagnosis, not a cure                                                        |
| One vague question             | 7B model at 51% on generated sounds, 50% is chance (AnyAudio-Judge)                                                                        | 6 to 12 separate yes/no items                              | 76%                                                                            |
| Written marks                  | Music Flamingo 72.8% of pairs right by marks 1 to 5 (MIRA)                                                                                 | probability of "yes" from the logits                       | 79.6%                                                                          |
| The same, sounds               | Qwen2.5-Omni 61.0% of pairs by choosing in words ([AQAScore](https://arxiv.org/abs/2601.14728), RELATE-Pair)                               | probability of "yes"                                       | 77.6%                                                                          |
| Describe first, judge the text | 57.8% of song pairs (MIRA), 67.1% of sound pairs (AQAScore)                                                                                | let the question hear the audio                            | 79.6% and 77.6%                                                                |
| Prefers a place in the order   | second clip chosen in both orders in 49.2% of cases for speaking rate ([AudioJudge](https://aclanthology.org/2026.eacl-long.168/), GPT-4o) | ask in both orders, count only agreement                   | shown as a detector. It grows as clips get closer                              |
| Order of the questions         | the order of criteria shifts marks ([rubric bias](https://arxiv.org/abs/2602.02219), text)                                                 | one question per call, or a few random orders              | "a small number" of orders suffices for most models                            |
| Prefers longer                 | all four judges leaned to the longer of two equal answers (AudioJudge, p < 0.01)                                                           | equal lengths, or compare only alike lengths               | not measured for sounds                                                        |
| Reward hacking                 | training on its own top picks raised TuneJury's score by 0.42 and moved the music away from real music (distance 1.76 to 2.43)             | two unlike judges, scores put on one scale, best-of-N only | SCORE, section 2 above                                                         |
| Trusts words over ears         | vision judges "reward plausible narratives over perceptually correct answers" ([ICML 2026](https://arxiv.org/abs/2606.02578))              | never show the judge the prompt or the maker's words       | [I] for audio                                                                  |

What follows:

- **Blind description** is a bad score and a useful alarm. Ask "what do you hear?" before the brief is shown. If a card
  sound is described as rain, flag it. I found no audio paper that measures "describe, then question" in one session.
- **Loudness.** Meta levelled loudness in its training data "to remove potential confounding effect introduced by audio
  volume". [S] [Audiobox Aesthetics](https://arxiv.org/html/2502.05139v1). I found no measurement of how much an audio
  language model loves loud sounds. Level first, and test it (section 7).
- **Examples in the prompt.** Four labelled examples joined into one audio file helped. Six and eight added little and
  sometimes hurt. Examples as separate clips barely helped. [S] AudioJudge, section 4, speech, hosted models.
- **Quality scores are a floor, not a taste.** Audiobox quality agrees 0.36 with people's overall mark on generated
  sounds. [S] Its paper, table 3. A Cyanite test of four songs saw its enjoyment score follow "catchiness or
  familiarity", and a poor MP3 score almost as high as a studio master. [S]
  [Cyanite](https://cyanite.ai/blog/meta-audiobox-aesthetics-review/), a vendor's small test. That is the wrong taste
  for music that must stay in the background.
- **What the judges cannot hear.** Qwen2.5-Omni and MOSS-Audio work at 16 kHz. So nothing above 8 kHz reaches them. [I]
  Hiss, dull tops and stereo faults need plain measurements.

## 5. Learning one person's taste

Evidence comes from pictures. I found no study of one person's taste in generated sounds or songs.

| Comparisons by one person | Right on unseen pairs, with his own weights | Same weights for everybody |
| ------------------------- | ------------------------------------------: | -------------------------: |
| 11 to 20                  |                                       73.1% |                      67.6% |
| 21 to 30                  |                                       74.6% |                      66.9% |
| 31 to 60                  |                                       77.1% |                      69.3% |
| over 60                   |                                       78.2% |                      70.3% |

- [S] [Personalize at Test Time](https://arxiv.org/abs/2610.09015), table 2, 631 users, a regularised Bradley-Terry fit
  on 50 dimensions. The groups hold different people, so it is not one learning curve.
- Those dimensions were trained on many users. With them frozen and no shared prior, 11 to 20 pairs still gave 71.0%.
- With ratings, agreement rose from 0.641 (none) to 0.707 (5), 0.724 (10) and 0.732 (20). [S]
  [PRISM](https://doi.org/10.1038/s41598-026-81389-x), table 7.
- Choosing which examples to ask about gave 0.714 against 0.703 for random ones, at 10. [S] The same.
- Correcting a music judge for each new generator took 10 pairs to match retraining with 250. [S] TuneJury, appendix D.
  That learns a bias of the generator, not a person.

A form that fits us [I]:

- `P(he prefers a to b) = sigmoid( s(a) - s(b) + w · (e(a) - e(b)) )`.
- `s` is the general score. `e` is the CLAP2 embedding, reduced to about 20 dimensions. `w` starts at zero with a strong
  prior, so without picks nothing changes.
- One screen of ten with three kept gives 21 pairs. They are not independent. Count such a screen as about seven.
- Use his picks as four examples in the prompt from the first day. Switch the head on at about 15 counted comparisons
  over at least 3 briefs. Give it at most half the weight until 60.
- Keep one shared `w`, plus a small own part per kind (short clicks, long beds, music).
- Record refusals with a reason in one word: wrong thing, ugly, tiring, too like another. Only "ugly" and "tiring" teach
  taste. "Wrong thing" teaches the judge of fit.

## 6. Recipe

The numbers are starting values that I chose from the evidence above. [I] Section 7 says how to correct them.

### From a brief to ten good, different sounds

| Step           | What                                                                                                                                                                                     | Number               |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| 1. Rubric      | A text model turns the brief into yes/no items, fixed before any take. Two of them must be answered no ("is there a voice?"). Reword an item if the judge also says yes to it on silence | 8 + 2                |
| 2. Prompts     | Each names source, action, material, room and character. Vary one named axis at a time, no paraphrases                                                                                   | 8 prompts            |
| 3. Takes       | Several seeds per prompt                                                                                                                                                                 | 6 each, 48           |
| 4. Gate        | Plain measurements: silence, clipping, length, late start, cut tail, hum. Trim, and level to one loudness                                                                                | drops what is broken |
| 5. Fit         | One call per item: the probability of the right answer. Mean of all items, and mean of the weakest quarter                                                                               | 10 calls a take      |
| 6. Quality     | Audiobox quality as a floor: drop the worst fifth, then ignore the number                                                                                                                | 1 call a take        |
| 7. Round two   | Take 4 prompts: 2 best on average, 2 best on the weakest quarter. Rewrite for items under 0.60. Same seeds                                                                               | 4 x 6 = 24           |
| 8. Round three | Only if fewer than 15 takes pass. Vary the best takes with new words instead of starting from noise                                                                                      | at most 16           |
| 9. The set     | MMR: 0.7 x score - 0.3 x likeness to the nearest chosen one. At most 2 per prompt                                                                                                        | 10                   |
| 10. The person | The ten in random order, plus 1 random take that passed the gate but was not chosen. Do not say which                                                                                    | 11 heard             |

- In total 72 to 88 takes, against 30 today.
- Stop when a round lifts neither the best score nor the number that passes by more than the judge's own wobble. Measure
  the wobble by judging 20 takes twice, with the questions in other words.
- "Heard 60 times a match" is no question for a listener of one take. Turn it into audible items: is it short, is the
  attack soft, is there no ringing tail, does it stay out of the way? [I]
- Set the limit for "too alike" from our own data: the median likeness of two seeds of one prompt.
- The 0.7 and 0.3 are a start, not a finding. Tune them on what he refuses as "too like another".
- [Stability's guide](https://github.com/Stability-AI/stable-audio-3/blob/main/docs/guides/prompting.md) asks for the
  source, the action and the production, a short set length, and `TrackType: SFX`. [S]

### From a brief to the three to five best of twenty songs

| Step               | What                                                                                                                                                  | Number              |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| 1. Rubric          | Theme, setting, instruments, mood, energy, structure, and what must not be there. Negative items: a voice, a hook that asks for attention, a big drop | 12 + 3              |
| 2. First songs     | 4 different prompts, 3 seeds each                                                                                                                     | 12                  |
| 3. Fit             | Each item on the whole song, and on three 30 s windows (start, middle, end). For "must not" items the worst window counts                             | 15 items x 4 a song |
| 4. Second songs    | 2 parents (best average, best weakest quarter), 2 rewrites each, same 2 seeds                                                                         | 8, so 20            |
| 5. Measured facts  | Tempo, key, loudness curve and loop seam from signal analysis, not from the judge                                                                     | 20                  |
| 6. Order           | 0.7 x fit + 0.3 x general preference, each put on one scale. With enough picks, half of the 0.3 goes to taste                                         | 20                  |
| 7. Pairs, optional | Best 8, every pair, both orders. Only an answer that survives the swap counts. Bradley-Terry with step 6 as the prior                                 | 28 pairs, 56 calls  |
| 8. The set         | MMR as above, lighter: 0.85 and 0.15                                                                                                                  | 5                   |
| 9. The person      | Five in order, with a reason each: the two items it meets best and the one it meets worst. Three more behind a press                                  | 5 + 3               |

- If the twenty songs exist already, do steps 1, 3 and 5 to 9.
- Step 7 must first beat step 6 on his past picks. Asked directly which of two sounds fits better, Qwen2.5-Omni was right
  in 61%. Comparing its two "yes" probabilities gave 77.6%. [S] AQAScore. All 190 pairs add little if its errors repeat.
- How long a list must be, for 20 songs [C]:

| Judge right on pairs | Best song in 3 | in 5 | in 8 | in 10 |
| -------------------- | -------------: | ---: | ---: | ----: |
| 63%                  |            38% |  54% |  70% |   79% |
| 73%                  |            62% |  76% |  89% |   93% |
| 80%                  |            77% |  89% |  96% |   98% |

- Take the reasons from the items and their probabilities. A free text by the judge can name things that are not there.
- MOSS-Music gave one track 120 and about 128 beats a minute in two readings. The track had 123. [S] [GGUF
  card](https://huggingface.co/scragnog/MOSS-Music-8B-Instruct-GGUF). So measure tempo and key.

### What the writer gets back

The brief, unchanged. The whole prompt of this branch. The items to preserve (over 0.60) and to repair (under 0.60),
with their numbers. What an earlier rewrite here broke. And the order to write one whole new prompt, no longer than the
last.

## 7. Tests before anybody trusts it

Use what he has already chosen and refused. It is the only truth we have.

| Test                                                            | Pass mark                                   |
| --------------------------------------------------------------- | ------------------------------------------- |
| His choice against a refused take of the same brief, 50 pairs   | at least 65%, and above CLAP2 alone         |
| The right brief against a brief from another moment, same sound | at least 85%                                |
| Items that must be no                                           | yes in at most 15%                          |
| Same take at -6 dB and +6 dB, without levelling                 | score moves less than the wobble            |
| Same take with half a second of silence added                   | the same                                    |
| Swapped order                                                   | same winner in at least 80%                 |
| The random eleventh take, kept for good                         | he keeps it clearly less often than the ten |

- The pass marks are my proposal. [I]
- With 50 pairs, a result of 65% is uncertain by about 13 points either way. [C] So repeat the test as picks come in.
- If a general judge fails the first test, its fit score still serves as a gate. The ranking then comes from his taste.

## 8. The models this recipe needs

VRAM marked [I] is worked out from file sizes. All of these hear one channel, so none judges the stereo image.

| Model and date                                                                                              | Size and VRAM                                                                 | Audio                                                  | Runs in                                                                                                                  | Licence                                          |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| `Qwen/Qwen2.5-Omni-7B`, 30 Apr 2025; `ggml-org/Qwen2.5-Omni-7B-GGUF`, 26 May 2025                           | 10.7B with its speech part. Q8: 8.1 + 1.5 GB of files, about 11 GB in use [I] | 16 kHz, 300 s a piece by its preprocessor              | [libmtmd](https://github.com/ggml-org/llama.cpp/blob/master/docs/multimodal.md), or transformers (the card names 4.51.3) | Apache 2.0, weights too                          |
| `cucl2/AnyAudio-Judge-7B`, 2 Jun 2026                                                                       | 17.9 GB in BF16: too big for 16 GB free. Needs 8-bit weights. I found no GGUF | as its base, Qwen2.5-Omni-7B                           | its package `anyaudio_judge`, `mode="logits"`                                                                            | "Apache-2.0, inheriting the license of the base" |
| `laion/clap2-large-audioxl-s1B`, 2 Dec 2026                                                                 | 340M, under 2 GB [I]                                                          | 32 kHz, any length, trained on 30 s at most            | `open_clip_torch>=4.2.1` or transformers                                                                                 | Apache 2.0                                       |
| `TuneJury/tunejury`, 13 Nov 2026, files `B2S_clap2_small_audio_text.pt` and `B1L_clap2_large_audio_only.pt` | small heads on CLAP2, under 2 GB [I]                                          | windows of 30 s, four at most                          | `open_clip_torch==4.2.2`                                                                                                 | these heads "are released under Apache-2.0"      |
| `OpenMOSS-Team/MOSS-Music-8B-Instruct`, 3 Dec 2026; `MOSS-Audio-8B-Instruct`, 25 Sep 2026                   | 9.05B each, 18.1 GB in BF16: only on an idle 24 GB card                       | Audio: 16 kHz. Longest piece not stated where I looked | own runtime, torch 2.9.1 with CUDA 12.8 (Music). The public GGUF is "not usable with llama.cpp alone"                    | Apache 2.0                                       |
| `facebook/audiobox-aesthetics`, 4 Mar 2025                                                                  | 104M, under 2 GB [I]                                                          | windows of about 10 s, then a mean                     | `audiobox_aesthetics`, Python 3.9+, torch 2.2+                                                                           | CC-BY 4.0: commercial use allowed, with credit   |

Apache 2.0 and CC-BY 4.0 allow commercial use. What else matters:

- **Qwen2.5-Omni-7B**: 76.3% on generated sounds and 71.4% on generated music with a rubric (AnyAudio-Judge, English),
  77.6% of sound pairs (AQAScore), 72.8% of song pairs (MIRA), MMAU 65.6. Its card quotes 31.11 GB in BF16, for a 15 s
  video.
- **AnyAudio-Judge-7B**: the paper's 84.7% on generated sounds belongs to the 30B model (63 GB). On songs the 7B got
  68.0% of pairs, less than its own base. Its datasets have their own licences: "please check them before commercial
  use".
- **CLAP2-L**: MAEB-30 53.6, HEAR-17 81.9 (its card). "About 94% of the samples carry a Creative Commons licence."
- **TuneJury B2S**: 72.9% of pairs on Music Arena and 76.2% on CMI-Pref, but 54.6% on battles from after its training.
  The main file `tunejury.pt` and the code repository are CC-BY-NC 4.0, so write our own loader. The card warns: "The
  training data includes non-commercial sources [...] so check those terms before commercial use." That risk remains.
- **MOSS**: MOSS-Audio has MMAU 77.0 and MMAU-Pro 57.5
  ([card](https://huggingface.co/OpenMOSS-Team/MOSS-Audio-8B-Instruct)). MOSS-Music got 62.6% of song pairs (MIRA), so
  it describes and does not rank.
- **Audiobox**: agrees with people 0.62 on quality and 0.64 on enjoyment, the axes it was trained for, on generated
  sounds.
- **Not for us: Music Flamingo** (`nvidia/music-flamingo-hf`, 5 October 2026) and **Audio Flamingo Next** (13 May 2026)
  are non-commercial. The licence says: "non-commercially" means "for academic purposes only". CMI-RM
  (`HaiwenXia/CMI-RM`), MERT and MuQ-MuLan are CC-BY-NC 4.0, non-commercial too.
- **Too big: Qwen3-Omni-30B-A3B** is Apache 2.0, but its smallest official GGUF is 18.6 + 1.3 GB. It got 74.2% of song
  pairs, 1.4 points more than the 7B.

## 9. Ranked shortlist

1. **Qwen2.5-Omni-7B with rubric and logits.** The only judge here that fits, is free to use, and has numbers on both
   sounds and songs.
2. **CLAP2-L.** It keeps the ten different, finds doubles, and carries the taste head. Cheap and new.
3. **TuneJury B2S or B1L.** The only general music preference score with an Apache licence that I found. Low weight, as
   it knows arena votes and not background music.
4. **AnyAudio-Judge-7B.** Made for exactly this question. It must first beat its own base on our sounds.
5. **MOSS-Music-8B and MOSS-Audio-8B.** For the blind description and for words to the writer. Not for the order.
6. **Audiobox Aesthetics.** To throw out the broken. Never to choose the best.

Build in this order: his picks as a test set, steps 4, 5 and 9 on today's thirty takes, round two, the taste head.

## 10. What I could not verify

- Whether rewrites pay for sound effects under two seconds, and how any of these judges does on such one-shot sounds.
- Whether ACE Music V1 Flash answers to rewrites as ACE-Step v1.5 Turbo does.
- How varied Stable Audio 3 Small SFX is per prompt, and how loudness moves the marks of an audio language model.
- Whether Q8 weights keep the published scores, and whether libmtmd gives the same probabilities as PyTorch.
- Measured VRAM and seconds per question on an RTX 4090. I ran no model.
- Taste learnt from one person's picks of sounds or songs. All numbers are from pictures.
- Whether MIRA's code may be reused. I found no licence file, so take the ideas and not the code.
- Legal weight of non-commercial training data behind an Apache head. That is a question for a lawyer.
