# Lightweight learner modeling for LLM tutors (#120)

**Date:** 2026-12-04
**Question:** Which learner-modeling approaches fit an LLM tutor with sparse, heterogeneous evidence (a handful of practice attempts per Project, chat turns, hints, skips), given that Moko shows no mastery levels and keeps no persistent misconception labels?
**Map:** Adaptive teaching: learner model, teaching policy and tutor persona (#117).
**Method:** I read the primary papers (abstracts or full text where open), checked every DOI against Crossref, and inspected two open implementations, pinned: [`CAHLR/pyBKT@3bf7788`](https://github.com/CAHLR/pyBKT/tree/3bf77884676338d969bbc7b9442a2f28578fb159) and [`CAHLR/OATutor@66a4ed6`](https://github.com/CAHLR/OATutor/tree/66a4ed6d493ab374e39b75e28138802725642055). I also checked Moko's current evidence shapes in `packages/learning/src`. Arxiv preprints without a stated peer-reviewed venue are labelled as preprints. **Established** marks what a source supports. **Recommendation** marks my judgement for Moko.
**Prior work, not repeated here:** `docs/research/2026-11-30-learnharness-teaching-practice-learner-state.md` covers how LearnHarness keeps "ideas taught" separate from "evidence about the learner", and finds no cross-session learner model and no mastery store there. This note covers the learner-modeling literature that LearnHarness's design leaves out.

---

## TL;DR

- **Classical knowledge tracing is the wrong tool for Moko's data.** BKT, IRT/logistic models and Elo all need three things Moko lacks: a fixed item pool, items tagged to knowledge components, and many observations per learner, item or skill (usually across many learners). Moko's Practice problems are generated fresh for each learner, carry no skill tags, and come in handfuls. The output these models produce, a per-skill mastery probability, is the very thing Moko has decided not to show.
- **LLM-era knowledge tracing does not change that verdict yet.** The best-documented result (LLMKT, LAK 2025) still labels knowledge components per turn and then runs a tracer, so it is a prediction engine. It is not an evidence store. Cold-start LLM tracers are preprints, fine-tuned on pooled datasets.
- **What carries over is the open learner model tradition.** Show the learner the model, let them challenge it, and have the system negotiate rather than silently overwrite. Moko already does this for Focus claims (inspect, challenge, append-only Correction). The global profile should follow the same pattern.
- **Self-report and preferences are weak predictors of learning.** Self-assessment correlates more with motivation and satisfaction than with learning (Sitzmann et al. 2010). Students learn more in active classes yet feel they learned less (Deslauriers et al. 2019). There is virtually no evidence for the "meshing" hypothesis behind learning styles (Pashler et al. 2008). Learner control has near-zero average effect (g = 0.05; Karich et al. 2014). Two attributes do predict what helps: **prior knowledge** (expertise reversal) and **interests or contexts** (personalisation to interests, Walkington 2013).
- **Recommended MVP:** no numeric learner model. Keep a small profile with two record kinds. **Stated** facts and preferences belong to the learner and carry provenance and a timestamp. **Observed** notes are inferred, each one citing attempt or message ids, with a confidence band, a timestamp and staleness. Scope-level state stays derived from attempts, as today. Detect misconceptions **per attempt**, at the feedback step, and anchor the detection to the Prepared solution rather than letting the model judge freely. Use preferences for presentation and pacing, never to decide what the learner has demonstrated.

---

## 1. Moko's evidence today (code-backed)

Practice problems are generated with a Prepared solution and recorded with a status (`active | left | skipped | revealed | submitted`), an attempt response, a classification (`independent | assisted`), feedback text and timestamps (`PracticeEvidenceRow`, `packages/learning/src/focus-activity.ts`). Focus claims cite `attemptIds` (`packages/learning/src/focus-model.ts`). Problems have no knowledge-component tags, no difficulty parameter and no cross-learner item identity. Every problem is a one-off. This is the deciding constraint for everything below.

## 2. Classical knowledge tracing: what each needs

| Technique                                             | What it estimates                                               | What it needs                                                                                                           | Fit for Moko |
| ----------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------ |
| **BKT** (Corbett & Anderson 1994)                     | P(skill known) per learner per skill, via a hidden Markov model | Four parameters per skill (prior, learn, guess, slip), fitted on many learners' sequences; every item mapped to a skill | Poor         |
| **IRT / logistic models** (AFM, PFA)                  | Learner ability, item difficulty, per-skill learning rates      | Item calibration on large samples; Q-matrix of item to skill                                                            | Poor         |
| **Elo-style** (Pelánek 2016; Klinkenberg et al. 2011) | Learner skill and item difficulty, updated online               | Items shared across many learners so difficulty can converge; a skill or item identity                                  | Poor         |
| **Deep KT** (Piech et al. 2015)                       | Next-response correctness                                       | Large interaction logs; item or skill IDs                                                                               | Poor         |

**Established:**

- **BKT's update is a per-skill Bayesian posterior over a binary correct/incorrect signal.** OATutor's implementation is the whole algorithm in about 15 lines ([`BKT-brain.js`](https://github.com/CAHLR/OATutor/blob/66a4ed6d493ab374e39b75e28138802725642055/src/models/BKT/BKT-brain.js)). It depends on hand-authored per-skill `probMastery/probTransit/probSlip/probGuess` and a `skillModel.json` mapping each problem to skills ([README](https://github.com/CAHLR/OATutor/blob/66a4ed6d493ab374e39b75e28138802725642055/README.md)). pyBKT fits those parameters from many students' sequences. Its README benchmarks fits on 500 and 5,000 synthetic students ([README](https://github.com/CAHLR/pyBKT/blob/3bf77884676338d969bbc7b9442a2f28578fb159/README.md); Badrinath, Wang & Pardos, [EDM 2021](https://educationaldatamining.org/EDM2021/virtual/static/pdf/EDM21_paper_237.pdf)). Original model: Corbett & Anderson, [UMUAI 4, 1994](https://doi.org/10.1007/BF01099821).
- **Knowledge models depend on a domain model, not only on the algorithm.** Pelánek's UMUAI overview: knowledge modeling "is inextricably linked to modeling the content of a particular domain, e.g., the definition of knowledge components, the mapping of specific items to these knowledge components, and the modeling of item difficulty." The purpose of the model also decides which outputs matter. "Instructional policies consider mainly model predictions, open learner modeling focuses on learner parameters" ([Pelánek 2017](https://doi.org/10.1007/s11257-017-9193-2)).
- **Calibration cost is the reason Elo exists in education.** BKT and PFA "may require calibration on large samples using nontrivial parameter estimation." Elo is "simple … easy to implement … small number of parameters … easily used in an online setting" with "comparable performance." It treats each answer as a match between student and item, and replaces the constant K with an uncertainty function U(n) = a/(1 + bn) so that early estimates move fast ([Pelánek 2016, accepted manuscript](https://doi.org/10.1016/j.compedu.2016.03.017)). Math Garden uses an Elo-like model for on-the-fly ability and difficulty estimation ([Klinkenberg, Straatemeier & van der Maas 2011](https://doi.org/10.1016/j.compedu.2011.02.003)). Even Elo needs **items that recur across learners** to estimate difficulty.
- **Deep models add little predictive value over simpler ones.** BKT extended with recency, contextual trial sequence, inter-skill similarity and individual ability "performs about as well as DKT" ([Khajah, Lindsey & Mozer 2016](https://arxiv.org/abs/1604.02416), preprint/EDM). The pyKT benchmark found "the improvement of many DLKT approaches is minimal compared to the very first DLKT model," and that faulty evaluation setups cause label leakage that inflates results ([Liu et al., NeurIPS 2022 D&B](https://arxiv.org/abs/2206.11460)). DKT itself: [Piech et al. 2015](https://arxiv.org/abs/1506.05908).

**Recommendation:** do not adopt BKT, IRT, Elo or DKT for the MVP. Each requires an authored item-to-skill map plus calibration data that Moko lacks. Generating skill tags with an LLM would manufacture a Q-matrix nobody has checked. The output is a mastery estimate, which contradicts the baseline decision on Project progress. Revisit only if Moko gains a reusable item bank with recurring items across many learners, which no current ticket proposes.

## 3. LLM-era knowledge tracing

**Established:**

- **LLMKT** ([Scarlatos, Baker & Lan, LAK 2025](https://arxiv.org/abs/2409.16490)) prompts an LLM to label the knowledge components in each dialogue turn and judge correctness, checks those labels against human experts, then applies KT methods over the dialogue. It "significantly outperforms existing KT methods" at predicting response correctness on two tutoring-dialogue datasets. The pipeline is still a knowledge tracer: the target is correctness prediction, and the knowledge-component layer is still required, only now generated.
- **Cold-start LLM tracers** report gains with little data, but they are fine-tuned on pooled multi-learner datasets. CLST is fine-tuned on math, social studies and science KT data and reports better results "with a dataset of fewer than 100 students" ([Jung et al. 2024, preprint](https://arxiv.org/abs/2406.10296)). Similar claims for option weighting ([LOKT, arXiv 2410.12872](https://arxiv.org/abs/2410.12872)) and next-token KT ([NTKT, arXiv 2511.02599](https://arxiv.org/abs/2511.02599)) are preprints, and I did not inspect their evaluation setups.
- **Detecting student errors is hard even for strong LLMs.** MathDial found GPT-3 "a good problem solver" but a poor tutor: it gave factually incorrect feedback and revealed solutions too early ([Macina et al., EMNLP Findings 2023](https://arxiv.org/abs/2305.14536)). Daheim et al. report that "finding the mistake in a student solution is challenging for current models" even when they reason well. Grounding the tutor's reply in an explicit verifier's output gave more targeted, more often correct responses with fewer hallucinations ([Daheim et al. 2024, preprint](https://arxiv.org/abs/2407.09136)). MRBench makes mistake identification and location explicit evaluation dimensions for AI tutors ([Maurya et al., NAACL 2025](https://arxiv.org/abs/2412.09416)).

**Recommendation:** LLM-era KT is not an MVP fit. It is a correctness predictor that needs training data or a generated knowledge-component layer, and it adds model calls on ordinary turns, which the map's budget rule forbids. The verifier result **does** transfer. Diagnose a misconception at the feedback step, against the Prepared solution and the learner's own response, and store it on that attempt. Moko already has both in hand when feedback is given, so this costs no extra call and matches the "misconceptions stay tied to specific attempts" baseline.

## 4. Open learner models: inspectable and correctable

**Established:**

- An **open learner model** makes the fitted model visible to the learner, "typically in the form of skillometers or progress bars" ([Pelánek 2017 §3.3](https://doi.org/10.1007/s11257-017-9193-2)). Bull & Kay's SMILI☺ framework classifies OLMs by what is shown, to whom, and how much control the learner has, and was revised for learning-analytics contexts ([Bull & Kay, IJAIED 2016](https://doi.org/10.1007/s40593-015-0090-8)).
- **Negotiated or editable models.** Mr Collins (Bull, Pain & Brna) built a collaboratively constructed model that learners could challenge through menu-based discussion. It modeled confidence and learning strategies as well as knowledge ([Birmingham record](https://research.birmingham.ac.uk/en/publications/mr-collins-a-collaboratively-constructed-inspectable-student-mode)). Kay's scrutable models allowed limited learner edits. _(I read these via secondary indexes and did not verify the full text.)_
- **OLMs can improve learning when paired with self-assessment.** In 122 high-school students using the Geometry Cognitive Tutor, periodic self-assessment against the OLM ("skill diaries") improved post-test results and helped lower performers' self-assessment accuracy ([Long & Aleven, AIED 2013](https://doi.org/10.1007/978-3-642-39112-5_26)). A follow-up with 302 students reported a learning benefit from the OLM and no main effect of shared control over problem selection ([Long & Aleven, UMUAI 2017](https://doi.org/10.1007/s11257-016-9186-6); I verified the DOI, but the abstract wording comes from indexes, not the full text).

**Recommendation:** adopt the OLM _interaction pattern_ (inspect, challenge, negotiated correction) and drop the conventional skillometer _display_. Moko's Focus claims with attempt citations and append-only Corrections already form an evidence-based OLM. Extend the same contract to the global profile: every entry is visible, every inferred entry shows its evidence, and the learner can confirm, correct or dismiss it. A dismissal is recorded and suppresses re-inference from the same evidence.

## 5. Explicit vs inferred attributes; confidence, provenance and decay

**Established:**

- **Learner judgements of their own learning are systematically biased.** People "often have a faulty mental model of how they learn and remember," and their judgements are swayed by current performance and fluency ([Bjork, Dunlosky & Kornell 2013](https://doi.org/10.1146/annurev-psych-113011-143823)). A meta-analysis of self-assessment found its strongest correlations were with motivation and satisfaction. Its relationship with cognitive learning was moderate and stayed weaker than the motivation link even under optimal conditions. Nearly a third of studies wrongly read self-assessment as evidence of learning ([Sitzmann et al. 2010](https://doi.org/10.5465/amle.9.2.zqr169)). In a randomized physics study, students "in the active classroom learn more, but they feel like they learn less" ([Deslauriers et al., PNAS 2019](https://doi.org/10.1073/pnas.1821936116)).
- **Explicit time decay is standard where memory matters.** Duolingo's half-life regression estimates a per-item memory "half-life" and cut recall-prediction error by 45%+ over baselines ([Settles & Meeder, ACL 2016](https://doi.org/10.18653/v1/P16-1174)). Elo variants shrink certainty with time since the last attempt ([Pelánek 2016](https://doi.org/10.1016/j.compedu.2016.03.017)).
- **LLM agent memory** commonly stores natural-language observations with timestamps and retrieves them by recency, importance and relevance, then synthesises reflections over them ([Park et al. 2023, Generative Agents](https://arxiv.org/abs/2304.03442)). This is an architecture pattern. It was not evaluated for learning.

**Recommendation:**

- Two record kinds, never merged. **Stated** entries ("I'm a backend engineer", "skip the analogies") are owned by the learner, carry `source: learner`, `stated_at` and the message id, and are authoritative about the learner's own preferences and facts. **Observed** entries are model inferences ("tends to skip check questions when the topic is replication") with `evidence: [attempt/message ids]`, `confidence: low | medium | high`, `observed_at` and `last_supported_at`.
- Use categorical confidence, not probabilities. Nothing here is calibrated, and a decimal would imply precision the data cannot support.
- Replace numeric decay with **staleness**. An observed entry not re-supported within a window (for example, 60 days or N later sessions) is shown as stale and stops feeding the policy until it is re-supported or confirmed. No forgetting-curve model is needed, because Moko does not schedule reviews.
- Self-report shapes _presentation_ and pacing. It never shapes claims about what the learner has demonstrated. This follows the baseline rule that self-report is not evidence, and the sources above support it.

## 6. Global profile vs subject-specific state

**Established:** prior knowledge is the most consistent learner attribute moderating which instruction works. Techniques "highly effective with inexperienced learners can lose their effectiveness and even have negative consequences" with more experienced learners: the expertise reversal effect ([Kalyuga et al. 2003](https://doi.org/10.1207/S15326985EP3801_4)). Prior knowledge is domain-specific by construction. Dunlosky et al. likewise treat prior knowledge and ability as moderators of technique utility ([PSPI 2013](https://doi.org/10.1177/1529100612453266)).

**Recommendation:** keep the global profile thin and domain-neutral: background, stated goals and constraints, interests, presentation preferences, and cross-scope behavioural observations with citations. Keep expertise-dependent state **scope-level** (Project or Standalone chat), derived from that scope's attempts and Reused attempts, as now. A learner who is expert in distributed systems and a novice in music theory shows why no single "level" can be global. The nontechnical case breaks a global level immediately.

## 7. Detecting misconceptions and comprehension difficulty from dialogue

**Established:**

- Error and misconception diagnosis by LLMs is unreliable without structure, and improves when grounded in an explicit verification step (§3: MathDial, Daheim et al., MRBench).
- Confusion is not purely negative. It can benefit learning when "properly induced, effectively regulated, and ultimately resolved," which argues for responding to signs of difficulty rather than avoiding them ([D'Mello et al., Learning and Instruction 2014](https://doi.org/10.1016/j.learninstruc.2012.05.003); summary via the authors' institution).

**Recommendation:** for the MVP, use only the signals Moko already records that need no extra call. These are hint acceptance (the Assisted classification), clarification requests, skips, revealed solutions, and an explicit "I don't get it". Use them as **in-scope, per-event** inputs to the teaching turn. A misconception diagnosis is written once, on the attempt's feedback, and stays there. The profile may hold a cited _observation_ ("several Assisted attempts on consistency models in Project X"). It never holds a label ("has the misconception that …"). Do not infer affect or personality from text. That is out of scope on the map.

## 8. Which preference signals predict learning

**Established:**

- **Learning styles:** a credible test requires a crossover interaction between style and method. Pashler et al. "found virtually no evidence for the interaction pattern," several sound studies "flatly contradict the popular meshing hypothesis," and "there is no adequate evidence base to justify incorporating learning-styles assessments into general educational practice" ([Pashler et al., PSPI 2008](https://doi.org/10.1111/j.1539-6053.2009.01038.x)). See also [Kirschner 2017](https://doi.org/10.1016/j.compedu.2016.12.006).
- **Learner control:** the overall effect of learner control in educational technology was "almost zero (g = 0.05)" across 29 effects from 18 studies ([Karich, Burns & Maki 2014](https://doi.org/10.3102/0034654314526064)).
- **Interest-based context does predict learning.** 145 Algebra I students randomly assigned to story problems personalised to their out-of-school interests solved problems faster and more accurately, with the largest gains for struggling students and for writing equations from stories. The gains persisted on normal problems after personalisation was removed ([Walkington 2013](https://doi.org/10.1037/a0031882)).
- **Prior knowledge** predicts which instructional format helps (§6).
- **Practice testing and distributed practice** have high utility across learners. Learners' preferred techniques, rereading and highlighting, are low utility ([Dunlosky et al. 2013](https://doi.org/10.1177/1529100612453266)). Preferences and effectiveness often diverge.

**Recommendation:** collect and use (a) background and prior-knowledge facts, which inform scope-level starting points, and (b) interests and application contexts, which inform example and problem framing. Honour presentation preferences ("shorter answers", "code first") for comfort and autonomy, and label them as preferences, not as levers on learning. Do not let a preference suppress retrieval practice: "just explain" can be honoured for a turn, but must not permanently turn off Practice problems. Never ask for or store a "learning style".

## 9. MVP verdict

| Technique                                                                          | Verdict          | Why                                                                                                 |
| ---------------------------------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------- |
| BKT / IRT / Elo / DKT                                                              | **Not adopt**    | Need item bank, skill tags and calibration data; output is mastery (§2)                             |
| LLM-era KT (LLMKT, CLST…)                                                          | **Not adopt**    | Correctness predictors; need training data or per-turn knowledge-component labels; extra calls (§3) |
| Open learner model: inspect, challenge, correct                                    | **Adopt**        | Already Moko's pattern for Focus; extend to profile (§4)                                            |
| Stated vs observed entries with provenance                                         | **Adopt**        | Self-report is biased; keeps facts apart from inferences (§5)                                       |
| Categorical confidence + staleness                                                 | **Adopt**        | Calibrated probabilities aren't attainable; no review schedule (§5)                                 |
| Thin global profile; scope-level demonstrated state                                | **Adopt**        | Prior knowledge is domain-specific (§6)                                                             |
| Per-attempt misconception diagnosis at feedback, anchored to the Prepared solution | **Adopt**        | Verification grounding improves diagnosis; matches baseline (§3, §7)                                |
| Interest/context personalisation                                                   | **Adopt**        | Randomized evidence of learning gains (§8)                                                          |
| Learning styles; affect or personality inference                                   | **Not adopt**    | No evidence (§8); out of scope on map                                                               |
| Preference-driven learner control as a learning lever                              | **Not as lever** | Near-zero average effect (§8); keep it as autonomy                                                  |

## 10. Evidence gaps

- All learning-outcome studies cited come from K-12 or undergraduate settings in maths, physics or geometry. None studies adult self-directed learners of applied technical topics with an LLM tutor. The transfer to Moko's distributed-systems learner is inference.
- I found no peer-reviewed evaluation of an editable, evidence-cited learner profile for an LLM tutor. The profile design in §5 combines established principles, but the design itself is untested.
- Several LLM-KT papers are preprints. I did not inspect their code or evaluation setups. pyKT's label-leakage warning applies to them.
- The OLM negotiation sources (Mr Collins, Kay) and the Long & Aleven 2017 abstract were read through indexes and secondary summaries, not full text.
