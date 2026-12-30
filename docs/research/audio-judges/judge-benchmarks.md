# How to benchmark an audio judge honestly

Research of 30 December 2026. It covers public sets with human ratings, metrics, sample sizes, controlled tests and a benchmark of at most 45 minutes of GPU time per judge. It does not rank the judges themselves.

Marks: **[S]** a linked source says it. **[M]** measured for this report from the released rating files, without playing audio or running a judge. **[I]** inferred here. The benchmark itself is a proposal.

## The short answer

1. No public set was found in which people rated sounds or songs for a moment in a game. The main test must be the owner's own choices. Public sets only show whether a judge hears at all.
2. The best public sets that we may use commercially are PAM (sound and music) and Music Arena (music). Both are CC BY 4.0.
3. Most sets with the best labels are non-commercial or carry no licence. See "What the licences allow".
4. A raw score on Music Arena proves little. In its instrumental votes the longer clip wins 75% of the time **[M]**. The best published reward model reaches 73.9% on the older part of the same votes [S,
   [CMI-RewardBench](https://arxiv.org/abs/2603.00610)].
5. General audio language models are weak at hearing damage. The best open model picks the more degraded of two clips 60.7% of the time, where a coin gives 50% [S, [MRMAD](https://aclanthology.org/2026.findings-emnlp.2196.pdf)].
   Controlled tests must therefore come first.
6. Twenty songs cannot give a verdict on their own. At a Spearman of 0.6 the 95% interval runs from 0.17 to 0.84.

## What the licences allow

- **CC BY 4.0** allows commercial use with attribution. PAM, Music Arena, AIME, FoleySet and Meta's aesthetics labels have it.
- **CC BY-NC** defines NonCommercial as "not primarily intended for or directed towards commercial advantage or monetary compensation" [S, [Creative Commons](https://wiki.creativecommons.org/NonCommercial_interpretation)]. The same
  page says the term "turns on the use, not the identity of the reuser". Choosing a tool that makes assets for games we sell is probably commercial use **[I]**. Treat these sets as closed until their authors say yes.
- **No licence** means no permission was given. RELATE, XACLE, MusicPrefs and BATON state none for their data.
- A licence on ratings does not clear the audio under them. Meta's labels for natural sound point to AudioSet clips from YouTube.

## Sound effects: sets with human ratings

"Ceiling" is the highest Spearman a perfect judge could reach against the average of these raters. It is the square root of the split-half reliability after the Spearman-Brown correction **[M]**. "Same generator" is that reliability
when only clips of one generator are compared, averaged over generators **[M]**. That is our case: all our takes come from one model.

| Set                                                                                                   | Rated by               | Clips and size            | Audio                       | Licence           | Ceiling             | Same generator          |
| ----------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------- | --------------------------- | ----------------- | ------------------- | ----------------------- |
| [PAM sound](https://zenodo.org/records/10737388)                                                      | 10 per clip            | 500, in 1.2 GB with music | 16 to 44.1 kHz              | CC BY 4.0         | 0.83 quality        | 0.65                    |
| [Meta labels for PAM](https://github.com/facebookresearch/audiobox-aesthetics)                        | 10 trained             | the same 500, 0.4 MB      | none of its own             | CC BY 4.0         | 0.77 to 0.83        | 0.50 to 0.65            |
| [AES-Natural sound](https://github.com/facebookresearch/audiobox-aesthetics)                          | 10 trained             | 1,000, labels only        | AudioSet, fetch it yourself | CC BY 4.0, labels | 0.84 to 0.89        | not relevant            |
| [XACLE 2027 evaluation](https://github.com/XACLE-Challenge/XACLE_Challenge_2027_evaluation_dataset)   | 4 per pair, 800 in all | 4,000, 1.06 GB            | 16 kHz mono, 10 s           | none stated       | 0.86 fit            | 0.64                    |
| [XACLE 2027 development](https://github.com/XACLE-Challenge/XACLE_Challenge_2027_development_dataset) | 4, test part 8         | 13,500, 3.65 GB           | 16 kHz mono, 10 s           | none stated       | 0.92 test part      | 0.80                    |
| [RELATE](https://github.com/sarulab-speech/RELATE)                                                    | about 4 per pair       | 5,460 pairs, 4.09 GB      | 16 kHz mono                 | none stated       | about 0.82          | 0.73, at least 4 raters |
| [AudioEval](https://huggingface.co/datasets/Hui519/AudioEval)                                         | 3 experts and 3 others | 4,200, 1.52 GB            | 16 kHz mono, 10 s           | CC BY-NC 4.0      | about 0.84, experts | 0.32 to 0.46            |
| [BATON](https://github.com/Hannieliao/Baton)                                                          | people, yes or no      | 2,763, size not checked   | Google Drive                | none stated       | no data             | no data                 |

The PAM row uses Meta's ten ratings per clip, because PAM's own file holds only averages.

What each set asks, and the known results:

- **PAM sound.** 100 captions, four generators and the real recording. Ten Mechanical Turk listeners rated overall quality (OVL) and relation to the text (REL) from 1 to 5 [S, [paper](https://arxiv.org/abs/2402.00282)]. Pearson with
  OVL is 0.65 for the PAM score. Pearson with Meta's production quality is 0.62 for Audiobox-Aesthetics [S, [Meta](https://arxiv.org/abs/2502.05139)].
- **PAM and Meta disagree.** The two groups' quality scores for the same sounds correlate at only 0.496 (Pearson) [S, same paper]. So "quality" must be defined in the prompt, or a judge is marked down for answering another question.
- **XACLE 2027.** Fit between words and sound, 0 to 10. The evaluation part was uploaded on 22 December 2026. It holds clips by 38 generators plus natural sounds, about four clips for each of 999 texts **[M]**. It includes 66 clips by
  "Stable Audio 3" and 132 by two versions of MOSS-SoundEffect **[M]**. It does not say which Stable Audio 3 model. Best: Spearman 0.739. Baseline: 0.518 [S, [results](https://xacle.org/2027/results.html)]. The 2026 edition was won
  with 0.640 [S, [results](https://xacle.org/2026/results.html)].
- **RELATE.** Fit, presence and order of events, 0 to 10. The authors' model reaches a Spearman of 0.383 and LAION-CLAP 0.351 [S, [paper](https://arxiv.org/abs/2506.23582)]. XACLE asks about the same with more clips, so use XACLE if
  its authors agree.
- **AudioEval.** The only sound set found that asks for usefulness, enjoyment, complexity, quality and fit at once. Best: Qwen-DisQA with a mean Pearson of 0.726 on experts and 0.708 on others. CLAP reaches 0.341 on expert fit [S,
  [paper](https://arxiv.org/abs/2510.14570)]. Only three experts rated, so it measures their taste.
- **AES-Natural sound.** Real recordings, not generated ones. Audiobox-Aesthetics reaches a Pearson of 0.728 on quality and 0.763 on enjoyment [S, [Meta](https://arxiv.org/abs/2502.05139)]. The sounds must be fetched from AudioSet, so
  it costs more work than PAM.
- **BATON.** 1,431 labels for completeness and 1,332 for order in time [S, [paper](https://arxiv.org/abs/2402.00744)]. It tests one older generator.

Sets that look right and are not:

- **[Audio-Alpaca](https://huggingface.co/datasets/declare-lab/audio-alpaca)** (15,025 rows, Apache 2.0). Its card names no human raters. Do not count it as human preference **[I]**.
- **[TTA-Bench](https://huggingface.co/datasets/Hui519/TTA-Bench)** (MIT). The paper reports over 118,000 human annotations, but the Hugging Face repository holds only the prompts. **[Rapidata
  text-2-audio](https://huggingface.co/datasets/Rapidata/text-2-audio-human-preference-benchmark)** asks which voice is friendlier, so it is speech.
- **[Audio-Reward-Bench](https://aclanthology.org/2026.emnlp-main.144/)** (1,000 generation pairs). Qwen3-Omni-30B-Thinking scores 63.4%, Gemini 3 Pro 78.6% and Audio-Reward-R1 80.1% [S]. A Gemini model filtered the labels and no
  download was found.
- **[BRACE](https://arxiv.org/abs/2512.10403)** (code Apache 2.0). Three people chose the better of two captions for one sound. It tests wrong words, not wrong sounds. It is a reserve for the fit test.
- **[CompA](https://arxiv.org/abs/2310.08753)** (2024). Experts wrote matching captions for sounds with the same events in another order. It has a right answer and no ratings. It suits a judge of scenes with several events, which our
  short effects rarely are.

### Game audio and sound design

- **[FoleySet](https://zenodo.org/records/20735877)** (June 2026, CC BY 4.0, 2.16 GB). 10,000 clips of 0.3 to 5 s at 44.1 kHz mono, in 73 classes, from CC0 recordings [S, [paper](https://arxiv.org/abs/2606.25980)]. It has class labels
  and no ratings. It is the best raw material for the controlled tests.
- **[MuVGM](https://transactions.ismir.net/articles/10.5334/tismir.381)** (7,129 game tracks). The music is copyrighted and access is by request. The moods and captions come from models, and the authors write that the work "did not
  involve human participants" [S]. It cannot test a judge.
- Searches for ratings of interface sounds, game sounds or background music in its setting found nothing to download.

## Music: sets with human ratings

| Set                                                                                                                         | Rated by                        | Items and size                         | Audio              | Licence                        | Reliability                       |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | -------------------------------------- | ------------------ | ------------------------------ | --------------------------------- |
| [PAM music](https://zenodo.org/records/10737388)                                                                            | 10 per clip                     | 500, inside the 1.2 GB                 | up to 44.1 kHz     | CC BY 4.0                      | ceiling 0.90, same generator 0.70 |
| [Music Arena](https://huggingface.co/datasets/music-arena/music-arena-dataset)                                              | 1,685 visitors                  | 8,117 battles, 35.7 GB                 | MP3                | CC BY 4.0                      | one vote per pair                 |
| [AIME](https://huggingface.co/datasets/disco-eth/AIME) with [survey](https://huggingface.co/datasets/disco-eth/AIME-survey) | over 2,500 people               | 15,600 votes, 62.3 GB                  | 10 s excerpts      | CC BY 4.0, tags NC             | one vote per pair                 |
| [MusicPrefs](https://huggingface.co/datasets/i-need-sleep/musicprefs)                                                       | 9 people                        | 2,515 pairs, 5.66 GB                   | 44.1 kHz           | none for the data              | 88% reached a majority            |
| [CMI-Pref](https://huggingface.co/datasets/HaiwenXia/cmi-pref)                                                              | 31 people                       | 4,027 votes, 15.0 GB                   | 48 kHz stereo MP3  | CC BY-NC-SA 4.0                | people agree 72% **[M]**          |
| [MusicEval](https://huggingface.co/datasets/BAAI/MusicEval)                                                                 | 14 experts, 5 per clip          | 2,748, 1.9 GB                          | 16 kHz mono, 22 s  | CC BY-NC 4.0                   | not measured                      |
| [SongEval](https://huggingface.co/datasets/ASLP-lab/SongEval)                                                               | 16 experts, 4 per song          | 2,399, 11.1 GB                         | whole songs, vocal | CC BY-NC-SA 4.0                | not measured                      |
| [MADB](https://huggingface.co/datasets/sirui1/MADB-Dataset)                                                                 | 30 trained, about 10 per track  | 9,999 rated, 2,630 with audio, 18.6 GB | MP3, about 3 min   | CC BY-NC 4.0                   | ceiling 0.91                      |
| [GroovaScore](https://github.com/inclusionAI/GroovaScore)                                                                   | 175 people, 3 per track         | 10,532, of which 2,688 instrumental    | no download found  | academic only                  | not measured                      |
| [SongBench](https://github.com/Tencent/SongBench)                                                                           | 10 experts, at least 3 per song | 11,717 vocal                           | no songs found     | "Commercial use is prohibited" | not measured                      |

What matters for our job:

- **Music Arena** has twelve monthly parts, July 2025 to July 2026. 1,790 battles are instrumental, have a winner and have both files **[M]**. Best published: SongEval-RM 73.9% and CMI-RM 73.4% on 1,340 older pairs [S,
  [CMI-RewardBench](https://arxiv.org/abs/2603.00610)].
- **Human ceiling of Music Arena.** Two authors relabelled 30 pairs blind. They matched the released vote 19 and 21 times of 30, and each other 26 times [S, [TuneJury](https://arxiv.org/abs/2606.17006)]. The interval for 21 of 30 is
  52% to 83%, so the ceiling is unknown.
- **CMI-Pref, test part.** CMI-RM 78.2%, SongEval-RM 72.4%, Gemini 3 Pro 65.8%, Qwen3-Omni 60.4% [S, CMI-RewardBench]. Only 125 of the 500 test pairs are plain text to music **[M]**.
- **PAM music.** Spearman 0.699 for CMI-RM, 0.698 for SongEval-RM and 0.411 for Qwen3-Omni [S, same paper].
- **MusicEval, test part.** Spearman 0.827 for CMI-RM and 0.809 for MuQ-Eval, which both trained on its other part [S, TuneJury]. It was also track 1 of AudioMOS 2025, where the winner beat the baseline by 20.8% in Spearman between
  generators [S, [summary](https://arxiv.org/abs/2509.01336)].
- **MusicPrefs** is instrumental only. The raters did not see the prompt [S, [paper](https://arxiv.org/abs/2503.16669)]. It can test taste and not theme.
- **MADB** has the public songs closest to ours: 405 instrumental songs by one generator (Suno), of 141 to 249 s for the middle 80% **[M]**. Their reliability is only 0.58, and 90% of the averages lie between 3.25 and 4.00 of 5
  **[M]**. Good songs from one generator are hard to rank, even for ten trained people. The card says "research purposes only".
- **MIREX 2026** ran the newest comparison on private votes. Its organisers also made CMI-RM and TuneJury. The best system scored 73.9% on 249 pairs, SongEval 72.7%, CMI-RM 65.9% and TuneJury 64.3%. Always answering "B" scored 59.0%
  [S, [results](https://www.music-ir.org/mirex/wiki/2026:Music_Evaluation_via_CMI-RewardBench_Results)]. The interval for 73.9% is 68.1% to 79.0%, so the first three places cannot be told apart.

Last changes on Hugging Face: Music Arena 9 August 2026, AudioEval 4 May 2026, MADB 6 May 2026, CMI-Pref 1 March 2026, MusicPrefs 27 January 2026, MusicEval 18 August 2025, SongEval 9 August 2025, AIME 11 March 2025.

### Which judges have already seen which set

A judge must not be marked on data it learnt from. Known overlaps [S, TuneJury and CMI-RewardBench]:

- SongEval-RM trained on SongEval, and CMI-RM on parts of CMI-Pref and MusicEval.
- TuneJury trained on Music Arena up to January 2026, and on MusicPrefs, AIME and SongEval.
- For general audio language models nobody can rule it out. Prefer votes from after the model's release.

## Two traps in the public numbers

**Trap 1: the name of the generator predicts the vote.** A lookup table that knows only who made a clip does this well **[M]**:

| Set                       | Score of a table with only the generator's name                                  |
| ------------------------- | -------------------------------------------------------------------------------- |
| Music Arena, instrumental | 80.2% of votes, against 73.9% for the best published reward model on older votes |
| AIME, music quality       | 68.6% of votes                                                                   |
| MusicPrefs, musicality    | 62.6% of votes                                                                   |
| CMI-Pref, test part       | 73.0% of votes                                                                   |
| AudioEval, expert scores  | Spearman 0.58 to 0.66                                                            |
| XACLE 2027 evaluation     | Spearman 0.48                                                                    |
| PAM sound                 | Spearman 0.31 to 0.36                                                            |

A judge can score well by telling old models from new ones. That skill is worth nothing to us, because all our takes come from one model. So report every result within one generator or between equal ones, beside the overall result.

**Trap 2: length.** The longer clip wins 1,223 of 1,625 instrumental Music Arena battles, which is 75.3% **[M]**. Over all battles with a winner up to December 2025, the
period of the published 73.9%, it wins 72.6% **[M]**. Newer generators make longer songs, so this is partly trap 1 again.

**The repair.** Keep instrumental battles with a winner. Both clips last at least 19.5 s. The visitor listened to each for at least 8 s. The two generators' win rates differ by less than 25 points. That leaves 259 battles, 518 files
and 600 MB **[M]**. In them the longer clip wins 48.1% and the better generator wins 55.2%. This subset, called "close pairs" below, tests hearing. The four limits were chosen for this report after looking at the data. Freeze the list
of battles before the first judge runs.

## Metrics: which one tells a good judge from a lucky one

| Metric                      | Use                                    | Why, or why not                                                                          |
| --------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------- |
| Precision at k, recall at k | main metric for 60 to 10               | It counts what the owner has to hear. State it beside chance.                            |
| "Best one kept"             | main metric for both jobs              | Losing the best take is the costly mistake.                                              |
| Spearman                    | main metric for 20 songs               | It is known from the literature. It is too noisy on one list, so average at least three. |
| Pairwise accuracy           | main metric for public votes           | It is easy to read. Pairs from one list are not independent. See below.                  |
| Kendall tau-b               | report beside Spearman                 | It handles ties. On a full list without ties, tau = 2 x pairwise accuracy - 1.           |
| NDCG at k                   | second metric for songs, marked 0 to 3 | With yes or no labels it says nearly the same as precision at k.                         |
| Calibration                 | only for "how sure"                    | Bin pairs by score margin. 150 pairs give three bins of 50, each within about 14 points. |
| Test-retest agreement       | gate                                   | A judge that contradicts itself cannot be right more often than it is stable.            |
| Position-swap agreement     | gate, for judges that compare two      | It shows who picks a place and not a sound.                                              |
| Pearson, mean squared error | leave out                              | They punish another scale, which does not matter for ranking.                            |

Two published warnings on stability:

- Six text judges changed their verdict in 11 to 14% of identical reruns. The 2026 judges decided 21 to 41% of matched comparisons on position [S, [The Coin Flip Judge](https://aclanthology.org/2026.groundlm-1.64.pdf)].
- Changing the order of the answers moved six audio language models by up to 24% [S, [Hearing the Order](https://www.isca-archive.org/interspeech_2026/lin26c_interspeech.pdf)].

### What a given judge is worth to us

Simulated with normal scores **[M]**. "Correlation" is between the judge and the owner's true liking.

| Correlation | 60 to 10: right picks | best of 60 kept | picks from the worse half | 20 to 5: right picks | best of 20 kept |
| ----------- | --------------------- | --------------- | ------------------------- | -------------------- | --------------- |
| 0 (chance)  | 1.7 of 10             | 17%             | 5.0                       | 1.3 of 5             | 25%             |
| 0.3         | 2.9                   | 38%             | 3.2                       | 1.9                  | 46%             |
| 0.5         | 4.0                   | 59%             | 2.0                       | 2.4                  | 62%             |
| 0.7         | 5.3                   | 81%             | 0.9                       | 3.0                  | 79%             |

A judge at 0.5 removes most bad takes and loses the best one four times in ten. It may sort the list. It may not delete anything unheard.

## Sample sizes, with the arithmetic

**Pairwise accuracy.** The rough 95% margin is 1.96 x sqrt(p(1-p)/n). For 70% and n = 100: 1.96 x sqrt(0.21/100) = 9.0 points.

| Pairs | 95% interval around 70% (Wilson) |
| ----- | -------------------------------- |
| 100   | 60.4 to 78.1                     |
| 200   | 63.3 to 75.9                     |
| 400   | 65.3 to 74.3                     |

**Pairs from one list overlap.** Twenty songs give 190 pairs, which are worth about 44 independent ones. Sixty sounds give 1,770, worth about 159 **[M, simulated]**. So draw the interval by resampling whole prompts or lists, never
single pairs.

**Spearman.** Take z = atanh(r) and the standard error sqrt((1 + r^2/2)/(n - 3)). For r = 0.6 and n = 20: z = 0.693, error = sqrt(1.18/17) = 0.263.
The margin is 1.96 x 0.263 = 0.516. The interval is tanh(0.177) to tanh(1.209), which is 0.17 to 0.84.

| Items | around 0.5   | around 0.7   |
| ----- | ------------ | ------------ |
| 20    | 0.05 to 0.78 | 0.32 to 0.88 |
| 60    | 0.27 to 0.68 | 0.52 to 0.82 |
| 200   | 0.38 to 0.60 | 0.61 to 0.77 |
| 500   | 0.43 to 0.57 | 0.65 to 0.75 |

**Several lists of 20.** By chance the Spearman of one list has a spread of 1/sqrt(19) = 0.23. For the mean of three lists it is 0.13. The mean must therefore reach 1.96 x 0.13 = 0.26 to beat chance.

**60 to 10.** Chance gives 1.67 right picks with a spread of 1.08. One round needs 5 right picks to beat chance (probability 0.8%), because 4 still has 5.2%. Five rounds give 8.3 of 50 by chance with a spread of 2.4, so 14 of 50 is
enough.

**Judge A against judge B.** Use the same items and count only those where the two differ (McNemar). If they differ on 30% of the items, then n = (2.8)^2 x 0.30 / d^2 for 80% power. A gap of 5 points needs about 940 items, 10 points
about 233. With 150 pairs only a gap of about 13 points shows. **Two judges closer than 13 points are a tie in this benchmark.** Then take the faster one or the one with the freer licence.

**Controlled tests.** With 30 sounds, 20 right already beats a coin (probability 4.9%). To be trusted a judge needs 27, with an interval of 74% to 97%.

## Controlled tests that catch a cheating judge

Each test changes one thing and keeps the rest. The right answer is then known without a rater.

| Test                      | How it is made                                                  | An honest judge                                          | What a failure means                     |
| ------------------------- | --------------------------------------------------------------- | -------------------------------------------------------- | ---------------------------------------- |
| Wrong words, far          | the description of another class                                | fit drops, quality stays                                 | it does not connect words and sound      |
| Wrong words, near         | a neighbouring class of FoleySet                                | fit drops                                                | it hears only the broad kind             |
| Right thing, wrong moment | same sound, but calm becomes a battle, or once becomes 60 times | fit drops, quality stays                                 | it checks the object and ignores the use |
| Clipping                  | 12 dB up, cut at full scale, level matched again                | quality drops, fit stays                                 | it is deaf to damage                     |
| Low bit rate              | MP3 at 24 kbit/s for sound, 32 for music                        | quality drops                                            | the same                                 |
| Cut tail or ending        | stop at 60% of the length without a fade                        | quality drops, the words name the end                    | it hears only the start                  |
| Loudness                  | the same file 12 dB lower                                       | nothing changes                                          | it prefers loud                          |
| Empty input               | silence, white noise, pink noise, room tone                     | lowest scores, says there is nothing                     | it reads the description and invents     |
| Words only                | right description, silence as audio                             | scores do not follow the human ratings of those captions | its score comes from the text            |
| Sound only                | real audio, no description                                      | fit agrees less with people, quality unchanged           | its fit score is a quality score         |

Reasons for these tests:

- A music benchmark could be answered up to 56.4% by models that heard nothing. Models given noise instead of music still scored above chance [S, [Are you really listening?](https://arxiv.org/abs/2504.00369)].
- Silence is not always the lowest. TuneJury gives silence -1.05 and white noise about -4, with real music at -0.18 [S, TuneJury]. So test each empty input by itself.
- TuneJury also scores a longer excerpt of the same music higher, up to 10 s [S, same paper]. So compare only equal lengths.
- In MRMAD experts found the more damaged clip 99% of the time and other people 94%. The best open model had 60.7% over the whole test, close to a coin [S].

Before the damaged copies are used, one person confirms that the damage can be heard in each. A test that people fail says nothing about a judge. Also record what the judge can hear: a model that takes 16 kHz mono loses everything
above 8 kHz and all stereo.

**Simple rivals.** Run these five on the same items without a GPU: length, loudness in LUFS, spectral centroid, share of clipped samples, and generator name where there is one. A judge that does not beat the best of them has shown
nothing.

## The proposed benchmark

### Two kinds of labels from the owner

- **Sounds.** Five moments of 30 takes. The owner names his best five in each. The [audition page](../../specs/010-audition/audition.md) already asks him to keep 1 to 8 of 30. Hide the judge's opinion while he chooses. Otherwise the
  test measures how well he was persuaded.
- **Songs.** Three lists of 20 songs, each with its theme and setting. He marks each song 0 to 3 and names his best three. At one minute a song that is one hour of listening.
- **His own ceiling.** He repeats one moment and one list at least a week later, in another order. No judge can be asked to agree with him more than he agrees with himself.

All loudness is matched first. All songs are cut to the same three windows of 30 s: start, middle and end. Judges with a shorter limit get the windows one by one, and their scores are averaged. That costs more calls, so such a judge
must be faster per call.

### What runs

One call returns two numbers, fit and quality. Read the expected value from the probabilities of the digits, not only the digit itself. That gives fewer ties. Fix the seed and the temperature at 0.

| Part                          | Items                                     | Calls     | Limit per call | Seconds               |
| ----------------------------- | ----------------------------------------- | --------- | -------------- | --------------------- |
| S1 PAM sound                  | 36 prompts x 5 sources                    | 180       | 1.5 s          | 270                   |
| S2 own takes                  | 5 moments x 30                            | 150       | 1.5 s          | 225                   |
| S3 controlled sounds          | 30 from FoleySet x 8 versions             | 240       | 1.5 s          | 360                   |
| S4 empty inputs               | 10                                        | 10        | 1.5 s          | 15                    |
| S5 repeats with other wording | 40                                        | 40        | 1.5 s          | 60                    |
| S6 words only, sound only     | 36 captions of S1, 2 moments of S2        | 96        | 1.5 s          | 144                   |
| M1 close pairs of Music Arena | 150 pairs, each clip once, or both orders | 300       | 2.5 s          | 750                   |
| M2 PAM music                  | 20 prompts x 5 sources                    | 100       | 1.5 s          | 150                   |
| M3 own songs                  | 3 lists x 20                              | 60        | 2.5 s          | 150                   |
| M4 controlled songs           | 15 x 6 versions                           | 90        | 2.5 s          | 225                   |
| M5 repeats                    | 20                                        | 20        | 2.5 s          | 50                    |
| Written advice                | 10 sounds, 10 songs                       | 20        | 6 s            | 120                   |
| Loading                       |                                           |           |                | 120                   |
| **Total**                     |                                           | **1,306** |                | **2,639 s, 44.0 min** |

- The limits per call are the budget, not a measurement **[I]**. Time 20 warm calls first and work out the total.
- A judge that compares hears two songs in each M1 call. It may need more than 2.5 s, so measure that call by itself.
- If a judge is too slow, cut in this order: M2, then S1 to 100, then M1 to 120 pairs. Never cut the controlled tests or the owner's labels.
- A judge for one job runs only its half: 1,074 s for S or 1,325 s for M, plus loading and written advice.
- The 8 versions in S3 are: clean, far words, near words, wrong moment, clipping, low bit rate, cut tail, 12 dB lower.
- The 6 versions in M4 are: clean, wrong theme, clipping, low bit rate, cut ending, 12 dB lower.
- S4 holds silence and three kinds of noise with real descriptions. S5 changes the wording, because the same call at temperature 0 repeats itself.
- Download once: PAM 1.2 GB, FoleySet 2.2 GB and 300 Music Arena files at about 0.35 GB. That is 3.7 GB.

### How to decide

**Gate 1, does it hear?** Every line must pass:

- far words: the clean version wins in at least 27 of 30 sounds, and wrong themes in at least 13 of 15 songs;
- clipping, low bit rate and cut tail: at least 24 of 30 each, and 12 of 15 for songs (probability by chance 1.8%);
- wrong moment and near words: at least 20 of 30 each;
- empty inputs score below 9 of 10 clean sounds;
- words only: no Spearman above 0.33 with the average human fit score of the 36 captions, which is the limit of chance;
- 12 dB lower changes the score by no more than the judge's own difference between repeats;
- repeats: Spearman of at least 0.8 between the two runs;
- judges that compare: the same winner in both orders in at least 80% of pairs. Count the rest as ties.

**Gate 2, does it agree with people?**

- S1 and M2: Spearman within each generator, averaged over the five sources, has a lower bound above 0.2.
- M1: at least 88 of 150 pairs right, which is 58.7% (probability by chance 2.0%), and more than the best simple rival.

**Gate 3, does it agree with the owner?** This one decides.

- S2: the judge's top 10 of each 30 holds the owner's five best. By chance that finds 8.3 of 25 with a spread of 2.2, so ask for at least 13. If he names another number, work out the chance again.
- M3: a mean Spearman of at least 0.26 over the three lists shows more than luck. To let it choose alone, ask for 0.6 and one of his best three in its top five in every list.

**What a result allows:**

| Result               | Role                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------- |
| fails gate 1         | none                                                                                  |
| passes gate 1 only   | alarm for damaged files                                                               |
| passes gates 1 and 2 | sorts the list, and the owner still sees all                                          |
| passes all three     | hides the lower half, and the owner hears a random 5 of the hidden ones in each round |

Never add the parts into one number. A judge can then hide deafness behind good taste.

**The written advice** needs its own check, since it feeds the next round. Give the judge ten damaged sounds and ten damaged songs. Count how often it names the right fault, and how often it names one that is not there. After that, the
only honest test is a trial: make 30 takes with the judge's advice and 30 with the old words, mix them, and let the owner choose blind. If he keeps 10 takes, at least 8 must come from the advised group (probability by chance 4.0%).

**Keep it honest.** Fix prompts and limits on two moments and one list that are not in the test. Do not tune on the test items. Add one new moment and one new list each month, and retire the oldest. Store every raw answer with the
model's revision.

## Ranked shortlist

1. **The owner's own choices** (S2 and M3). It is the only test of our two jobs, on our generators, with his taste.
2. **Controlled tests from FoleySet and our own songs** (S3, S4, M4). The right answers are known, FoleySet is CC BY 4.0, and open models are weak here.
3. **PAM, sound and music, with Meta's labels.** CC BY 4.0, ten raters per clip, and people still agree within one generator.
4. **Music Arena, close pairs.** CC BY 4.0, real votes on generators up to July 2026, and new parts keep coming. Use it only after the repair above.
5. **XACLE 2027 evaluation.** The newest set and the largest for fit, and it holds Stable Audio 3. Ask contact@xacle.org for permission first.
6. **MADB, the 405 instrumental Suno songs.** The nearest to ranking songs by one generator. It is non-commercial, so ask first.

AudioEval is the reserve for number 5, because it asks about usefulness. It is non-commercial too.

## What could not be verified

- Whether using an NC set to choose an internal tool counts as commercial. No source settles it for this case.
- Whether the owners of RELATE, XACLE, MusicPrefs and BATON allow commercial use. Their pages do not say.
- Which Stable Audio 3 model made the 66 clips in XACLE.
- The speed of any judge on our cards. The seconds in the budget are limits, not measurements.
- The size of BATON, and whether GroovaScore's tracks will be released. MRMAD's GitHub repository is empty today.
- The licence of the generated audio inside Music Arena and AIME. Commercial services made part of it. Only the card's licence was read.
- The human ceiling of Music Arena. The only probe has 30 pairs.
- The ceilings for PAM and Meta's labels are cautious if the same ten people rated every clip. The files do not name the raters.
- "Same generator" for AudioEval was computed after removing each rater's own average. Without that step it falls to about zero for some questions, because the raters use different scales.
- The search used public search engines, Hugging Face and arXiv. A set in another language or behind a form may have been missed.
