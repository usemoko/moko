# Evaluating adaptive LLM tutors (#123)

**Date:** 2026-12-04
**Question:** What methods and benchmarks exist for evaluating LLM tutors' pedagogical quality and adaptation, and which are cheap enough to run alongside an MVP?
**Map:** [Adaptive teaching: learner model, teaching policy and tutor persona](https://github.com/usemoko/moko/issues/117). Feeds [Decide the evaluation suite and success criteria for adaptive teaching](https://github.com/usemoko/moko/issues/132).
**Method:** Read primary papers (arXiv/ACL/PNAS abstracts and full HTML where available) and inspected benchmark code in three repos, pinned below. Nothing was run against a model. Each claim is tagged **[source]** (stated by the cited source), **[code]** (read in the pinned repo), or **[rec]** (my recommendation or inference). Moko terms follow `docs/learning/GLOSSARY.md`.

Pinned repos inspected:

- [`eth-lre/mathtutorbench`](https://github.com/eth-lre/mathtutorbench/tree/6faed173ec2bef55cb899b2a3e0f93982f9cb176) @ `6faed17` (2026-08-27)
- [`princeton-nlp/LM-Science-Tutor`](https://github.com/princeton-nlp/LM-Science-Tutor/tree/82c63dc719d13857468508adbd856c7be33840e1) @ `82c63dc` (2024-08-06), TutorEval
- [`eth-nlped/mathdial`](https://github.com/eth-nlped/mathdial/tree/600350952cf11f9d7e745df059b4e5723b34aa6e) @ `6003509` (2026-11-09)
- [`kaushal0494/UnifyingAITutorEvaluation`](https://github.com/kaushal0494/UnifyingAITutorEvaluation/tree/bbef521ddb875f2cc8a5ee798f4066965a7cfd8a) @ `bbef521` (2026-03-02), MRBench. I read the README and file listing only.

---

## TL;DR

- **No cheap method measures learning.** The cheap methods are pedagogy rubrics scored by an LLM judge, scripted simulated learners, and fixed benchmarks. They measure tutor _behaviour_: whether it locates the mistake, withholds the answer, gives actionable guidance and adapts to the stated level. Learning itself (comprehension, retention, transfer) has only been shown by field RCTs with hundreds of students, and evidence for transfer and delayed retention is thin even there ([Adak et al. 2026](https://arxiv.org/abs/2610.15692)).
- **LLM judges are unreliable on the pedagogical dimensions that matter most.** On MRBench, Prometheus2 and Llama-3.1-8B judges correlate with humans at roughly −0.8 to +0.18 Pearson, mostly negative ([Maurya et al., NAACL 2025](https://arxiv.org/abs/2412.09416)). Trained humans agree at κ ≈ 0.65 to 0.71. In the BEA 2025 shared task, the best system reached macro-F1 71.8 on mistake identification but only 58.3 on providing guidance ([Kochmar et al. 2025](https://arxiv.org/abs/2507.10579)). Strong general judges agree with humans more than 80% of the time on open chat, but show position, verbosity and self-enhancement bias ([Zheng et al., NeurIPS 2023](https://arxiv.org/abs/2306.05685)).
- **Simulated learners help with behavioural regression testing, but they are not a stand-in for learners.** Prompted student simulators "perform poorly" against real tutoring data ([Scarlatos et al., ACL 2026](https://arxiv.org/abs/2601.04025)). They also show near-zero misconception faithfulness: they drop the seeded misconception after _any_ corrective feedback, whether or not it targets that misconception ([Do, Sonkar & Sachan 2026](https://arxiv.org/abs/2605.12748)). A simulator therefore makes weak tutoring look effective.
- **Direct evidence that personalization helps is scarce, and it concerns sequencing, not persona.** The cleanest result: the same chatbot with RL-personalized practice-problem sequencing, compared with a fixed sequence, raised unassisted final-exam scores by 0.15 SD (770 students, 10 schools; [Chung et al. 2026 preprint](https://hamsabastani.github.io/llmRL_doe.pdf)). A guardrailed tutor prompt removed most of the harm that an unguarded ChatGPT-style tutor did to unassisted exam scores ([Bastani et al., PNAS 2025](https://doi.org/10.1073/pnas.2422633122)). I found no published study isolating a dynamic _persona_ against a static one.
- **Recommendation [rec]:** use a four-layer suite, all designed now and none run yet:
  - **L0:** deterministic cost and leak metrics.
  - **L1:** scripted simulated learners with seeded misconceptions, one technical and one nontechnical domain, gated by a simulator-validity check.
  - **L2:** a pairwise, order-swapped LLM judge on a reduced MRBench + LearnLM rubric, kept only for dimensions that pass calibration against ~50 human-labelled items.
  - **L3:** a small blinded expert spot check.

  Learner outcomes, meaning later Independent attempts on fresh Practice problems, are named as the eventual ground truth but deferred. Section 4 has the details.

---

## 1. Candidate methods, with validity evidence and cost

### 1.1 Turn-level pedagogy rubrics: MRBench / the unified taxonomy

- **What it is [source]:** an eight-dimension taxonomy for tutor responses to a student mistake ([Maurya et al., NAACL 2025](https://arxiv.org/abs/2412.09416)). MRBench v1 has 192 dialogues and 1,596 responses from 7 LLM tutors plus novice and expert humans, drawn from MathDial and Bridge.
- **Dimensions and labels [source]:** [repo README](https://github.com/kaushal0494/UnifyingAITutorEvaluation/tree/bbef521ddb875f2cc8a5ee798f4066965a7cfd8a): Mistake identification, Mistake location, Revealing of the answer, Providing guidance, Actionability, Coherence, Tutor tone, Humanlikeness. Most take Yes / To some extent / No. Tone is Encouraging / Neutral / Offensive. Revealing the answer is Yes (correct) / Yes (incorrect) / No. Annotation guidelines and forms are in `Human_Annotation_Guidelines_Resources/`. Licence CC BY-SA 4.0. The repo holds `MRBench_V1.json` and `MRBench_V2.json` and ships no judge code.
- **Validity [source]:**
  - Human agreement: Fleiss κ 0.65 in the pilot (4 annotators) and mean pairwise Cohen κ 0.71 in the main study (40 doubly-annotated items).
  - LLM judges fail. Prometheus2 and Llama-3.1-8B correlate with humans in ranges such as −0.72 to 0.04 on Providing guidance and −0.71 to −0.11 on Tutor tone. Only Humanlikeness is weakly positive (up to 0.18).
- **What the benchmark showed about tutors [source]:**
  - GPT-4 revealed the answer in about 47% of responses: "a good QA system but a relatively poor tutor".
  - Expert humans beat novices.
  - Every tutor, human ones included, falls short on some dimension.
- **Follow-up, the BEA 2025 shared task [source]:** over 50 teams; best macro-F1 was 71.81 on mistake identification and 58.34 on providing guidance ([Kochmar et al. 2025](https://arxiv.org/abs/2507.10579)). Automatic assessment improves with fine-tuning but stays weakest on guidance quality.
- **Cost:** one judge call per scored turn, or per transcript if dimensions are batched. Re-annotating with humans is the expensive part.
- **Fit [rec]:** the dimensions map closely onto Moko's existing rules: Prepared solution hidden until submit or reveal, Hint vs Clarification, Corrections. Take Mistake identification, Mistake location, Revealing of the answer, Providing guidance and Actionability directly. Treat Revealing of the answer as a deterministic check (L0) wherever Moko can detect a Prepared solution leaking. Use the published guidelines when labelling the calibration set.

### 1.2 LearnLM evaluations (Google)

- **Large expert study [source]:** [LearnLM: Improving Gemini for Learning (2024)](https://arxiv.org/abs/2412.16429).
  - 49 scenario templates.
  - 168 pedagogy experts role-played learners: each paired, blinded and randomized, at least 10 turns, both systems given identical system instructions, grounding and opening query.
  - 228 further experts rated the transcripts: 2,360 conversations and 10,192 assessments in total.
  - 29 rubric items on a 7-point scale, plus five side-by-side preference categories, analysed with Bayesian hierarchical regression.
  - Results: preferred over GPT-4o by +31%, over Claude 3.5 Sonnet by +11% and over Gemini 1.5 Pro by +13%.
  - No inter-rater reliability statistic or cost is reported.
- **Earlier report [source]:** [Towards Responsible Development of Generative AI for Education (Jurenka et al. 2024)](https://arxiv.org/abs/2407.12687).
  - Seven benchmarks, mixing human ratings (unguided learners, turn-level and conversation-level teacher ratings, side-by-side) with automatic "Language Model Evaluations".
  - The automatic ones are narrow LLM critics, one per pedagogy task: manage cognitive load, encourage active learning, deepen metacognition, identify and address misconceptions, motivate, adapt to the learner's goals and needs, adapt to the learner's level. Some critics are given privileged information such as the solution.
  - The authors report a "surprisingly strong correlation with human judgements" but give no coefficient in the text I read. They also warn that critics can overfit their validation sets and should be read as spot checks.
  - The unguided-learner study was small (n=33 vs n=27). Only "confidence applying what they learned" reached significance.
  - The report notes that very few studies measure real learning outcomes, and that most rely on paid raters role-playing learners.
- **Cost:** the human study is far beyond MVP budget. The design is reusable.
- **Fit [rec]:** borrow three things.
  - The paired, blinded protocol with identical instructions and a minimum turn count, for both L2 and L3.
  - The two _adaptation_ critic definitions (adapt to goals and needs, adapt to level). MRBench has no adaptation dimension, and these are the dimensions that separate the static arms from the dynamic ones.
  - The practice of narrow, single-capability critics over one global "rate this tutor" score.

### 1.3 MathTutorBench (code inspected)

- **What it is [source]:** seven tasks grouped under three skills: Math expertise (problem solving, Socratic questioning), Student understanding (solution correctness, mistake location, mistake correction), and Pedagogy (scaffolding and pedagogy-following, each in normal and hard variants) ([Macina et al., EMNLP 2025](https://arxiv.org/abs/2502.18940)).
- **How pedagogy is scored [code]:**
  - The pedagogy score is a **win rate against the ground-truth human teacher turn**, computed by a 1.5B reward model (`eth-nlped/Qwen2.5-1.5B-pedagogical-rewardmodel`).
  - The scorer is `reward_model/compute_scaffolding_score.py`. Its judging instruction rewards scaffolding, correctness and actionability, and penalizes revealing the full answer.
  - The built-in metric for `pedagogy_following` (`tasks/pedagogy_following.py`) only checks whether the response contains a question. It is a smoke test; the reward model carries the real signal.
  - The tutor system prompt is a plain field in `configs/pedagogy_following.yaml`, so a different teaching prompt can be substituted without code changes.
  - Data: `datasets/mathdial_bridge.json` (1,150 items).
- **Cost [source, README]:** about $35 via OpenRouter for a full run on a non-reasoning model such as Claude Sonnet 4.6, and $100 to $200 for reasoning models. The reward-model pass takes under 10 minutes on one GPU.
- **Validity [source]:** the reward model distinguishes expert from novice teacher turns "with high accuracy" (no figure on the abstract page).
- **Headline finding [source]:** subject expertise does not imply pedagogy; the two trade off, and tutoring gets harder over longer dialogues. The README leaderboard shows this. Qwen2.5-Math-7B scores 0.88 on problem solving but 0.06 to 0.07 on the pedagogy win rates.
- **Fit [rec]:** math only and single-turn continuation, so it cannot see adaptation across turns. Useful once, as a cheap external sanity check on the **static expert** prompt against **static generic**, by swapping the config `system_prompt`. Not a core suite component.

### 1.4 TutorEval (code inspected)

- **What it is [source, README]:** 834 student-perspective questions about STEM textbook chapters, written by 17 experts (370 of them answerable closed-book) ([Chevalier et al. 2024](https://arxiv.org/abs/2402.11111)).
- **Grading [code]:** `tutoreval/grade.py` asks a GPT-4 grader (`gpt-4-1106-preview` by default) to compare the answer with expert-written _key points_, then parses `presentation` and `correctness` scores out of 3 with a regex.
- **Calibration data [code]:** `tutoreval/human_gpt_grades.csv` holds human grades alongside GPT-4 grades, so a substitute judge can be calibrated against it.
- **Fit [rec]:** it measures single-turn explanation quality against key points, not dialogue pedagogy or adaptation. The reusable idea is **expert-written key points as a judge reference**, which is cheap for the distributed-systems scripts. The human/GPT grade file shows the calibration pattern to copy.

### 1.5 Simulated learners: MathDial and successors (code inspected)

- **How MathDial was built [source]:** human teachers tutored an LLM prompted with a student profile and an _incorrect solution_, producing 2,861 dialogues. Teachers labelled whether each confusion and interaction looked typical of a 7th-grader ([Macina et al., EMNLP Findings 2023](https://arxiv.org/abs/2305.14536)).
- **Interactive evaluation [code]:** `interactivetutoring/evaluate.py` computes **Success@k** (the student states the correct numeric answer within k turns) and **Telling@k** (the teacher states it first) with string matching only. No judge is involved.
- **The simulated student [code]:** `students.py` prompts `gpt-3.5-turbo-instruct` at temperature 0 with a persona, the problem and the seeded wrong solution, plus the instruction: "Only when the teacher provides several good reasoning questions, [student] understands the problem and corrects the solution." The learning dynamics are therefore _written into the script_.
- **Validity evidence [source]:**
  - [Scarlatos et al., ACL 2026](https://arxiv.org/abs/2601.04025) proposed linguistic, behavioural and cognitive metrics for simulated students against real math tutoring data. Prompted simulators performed poorly; SFT and preference optimization did much better but were "still limited".
  - [Do, Sonkar & Sachan 2026 (preprint)](https://arxiv.org/abs/2605.12748) compared targeted feedback, feedback aimed at a different plausible misconception, and generic "that's wrong" feedback. Across 7 LLMs (4B to 120B) the **Selective Flip Score** was near zero: simulators correct themselves about equally often under all three. They call this "sycophantic problem solving".
  - [Yuan et al. 2026 (preprint)](https://arxiv.org/abs/2601.05473) describe a "competence paradox": capable LLMs playing partial learners make unrealistic errors. They propose an explicit _Epistemic State Specification_ covering what the learner knows, how its errors are structured and how its state changes.
  - [Scarlatos et al., AIED 2025](https://arxiv.org/abs/2503.06424) train tutors on an LLM student model's predicted correctness combined with a GPT-4o rubric score. Simulated outcomes are being used as an optimization signal, but they rest on the simulators above.
- **Cost:** about two calls per turn (tutor + simulator), with no judge needed for Success/Telling-style metrics.
- **Fit [rec]:** simulated learners are the only cheap way to exercise _adaptation_: profile facts, stated preferences, seeded misconceptions, and events such as repeated Assisted attempts that should trigger a policy update. Three constraints:
  - (a) Script the learner's state explicitly in ESS style: known facts, the misconception, and what feedback should and should not flip it.
  - (b) Validate the simulator before trusting results by running the targeted / misaligned / generic probes. If the simulator flips under misaligned feedback, its Success numbers mean nothing.
  - (c) Report simulator results as behaviour, never as learning.

### 1.6 Learner-outcome evaluation (comprehension, retention, transfer)

Established field results [source]:

| Study                                                                                                                   | Design                                                                  | Arms                                                                                                                                 | Outcome                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| [Bastani et al., PNAS 2025](https://doi.org/10.1073/pnas.2422633122) ([SSRN](https://papers.ssrn.com/abstract=4895486)) | Field experiment, ~1,000 high-school math students (Turkey)             | GPT Base (ChatGPT-like) vs GPT Tutor (guardrailed prompts) vs no access                                                              | Practice improved with access. On the later **unassisted** exam GPT Base was ~17% worse than control; GPT Tutor largely removed the harm |
| [Kestin et al., Sci. Rep. 2025](https://doi.org/10.1038/s41598-025-97652-6)                                             | Crossover RCT, Harvard physics, N=194                                   | Research-designed AI tutor at home vs in-class active learning                                                                       | Higher post-test (median 4.5 vs 3.5), more than double the median learning gain, in less time. Immediate post-test only                  |
| [LearnLM Team & Eedi 2025](https://arxiv.org/abs/2512.23633)                                                            | Exploratory RCT, 165 students, 5 UK schools                             | LearnLM drafts supervised by human tutors vs human tutors alone                                                                      | At least as good on every outcome. Novel-problem success 66.2% vs 60.7%; 76.4% of drafts sent with zero or minimal edits                 |
| [Chung, Zhang, Kung, Bastani & Bastani 2026 (preprint)](https://hamsabastani.github.io/llmRL_doe.pdf)                   | Randomized, 770 students, 10 Taipei high schools, 5-month Python course | Same chatbot; fixed practice sequence vs RL adaptive sequencing (LLM-derived signals, particle-filter knowledge state, MPC planning) | **+0.15 SD** on the unassisted final exam; mediation points to engagement                                                                |

Synthesis [source]: [Adak et al. 2026](https://arxiv.org/abs/2610.15692) find the evidence thinnest for "learner-conditioned intervention, human learning gains, and especially transfer or delayed retention". They also find that benefits depend on pedagogical structure and on how learning is measured.

Fit [rec]:

- The measure every study above relies on is **unassisted performance on fresh problems after tutoring**. Moko already records this as Independent attempts on fresh Practice problems.
- An outcome layer could compare Independent-attempt success on fresh problems opened days later, across arms.
- This needs real learners and randomization. Running it is out of scope for this map, but the suite should be designed so the same metrics plug in later.
- It must stay an evaluation metric, not a mastery claim shown to the learner. The [Project progress decision](https://github.com/usemoko/moko/issues/65) still holds.

### 1.7 LLM-as-judge reliability and known biases

- **General biases [source]:** [Zheng et al., NeurIPS 2023](https://arxiv.org/abs/2306.05685) documents position bias, verbosity bias, self-enhancement bias (a judge favouring its own model family) and limited reasoning on maths and logic. GPT-4 agrees with humans more than 80% of the time on general chat, about the same as humans agree with each other.
- **Tutoring specifically [source]:**
  - Small open judges are anti-correlated with humans on most MRBench dimensions (§1.1).
  - Automatic assessment is weakest on guidance quality (BEA 2025, §1.1).
  - LearnLM's narrow critics correlate well with humans, but no coefficient is published (§1.2).
- **Mitigations [rec, built from the sources]:**
  - Judge **pairwise in both orders** and count only order-consistent wins (counters position bias).
  - Use a judge from a **different model family** than the tutor arms (counters self-enhancement).
  - Give the judge **privileged references** (the Prepared solution, the seeded misconception, expert key points) so it checks content rather than fluency (counters verbosity and reasoning limits; pattern from TutorEval and LearnLM).
  - Use one narrow critic per dimension.
  - Before trusting any dimension, **calibrate** it on ~50 human-labelled items using MRBench guidelines. Drop any dimension whose judge-human agreement falls well below the human κ ≈ 0.65 to 0.71 baseline.

### 1.8 Cost metrics

No source defines a standard cost metric for tutors. MathTutorBench reports dollars per run and tokens per second, and LearnLM reports none. The map sets the budget: no extra provider calls on ordinary turns, and every call spends the learner's quota.

[rec] Record per arm:

- provider calls per learner turn, split into ordinary and event-triggered
- input and output tokens per turn, including the system prompt and persona/policy size, which is where dynamic arms add cost
- p50 and p95 latency to first token and to completion
- extra calls and tokens per adaptation event (policy creation and updates)

Separately, record evaluation cost per run: simulator, judge and human minutes.

---

## 2. Static vs personalized: what is actually measured

- **Personalized sequencing beats fixed sequencing** with the same chatbot: +0.15 SD unassisted (Chung et al. 2026, preprint). This is the closest analogue to Moko's "dynamic policy" arms, but it adapts _which problem comes next_, not the tutor's voice.
- **Prompt and pedagogy design changes outcomes** (Bastani et al. 2025; Kestin et al. 2025). This supports **static expert** over **static generic** as a meaningful contrast.
- **Pedagogy-tuned beats prompted** on expert ratings (LearnLM vs prompted Gemini and GPT-4o) and on MathTutorBench pedagogy win rates. The evidence is behavioural, not learning outcomes.
- **No primary study found** isolates a dynamically generated tutor _persona_ against a static one on learning outcomes or expert ratings. A secondary essay cited a null personalization result from rural China, but I could not find the primary study, so it is not used here.

[rec] For Moko, the persona layer has the weakest prior support and the dynamic-policy layer the strongest. The suite should be able to show a persona layer adding nothing.

---

## 3. Method comparison at a glance

| Method                                                 | Measures                                  | Validity evidence                                                    | Marginal cost                          | Sees adaptation?                                  |
| ------------------------------------------------------ | ----------------------------------------- | -------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------- |
| Deterministic checks (leaks, Telling@k, calls, tokens) | Rule compliance, cost                     | Exact by construction                                                | ~0                                     | Only via event counts                             |
| MRBench-style rubric + LLM judge                       | Turn pedagogy                             | Humans κ≈0.7; small judges fail; best automatic F1 58 to 72          | 1 judge call per turn or transcript    | No (turn-level)                                   |
| LearnLM adaptation critics                             | Adapts to goals and level                 | "Strong" correlation, unquantified                                   | 1 judge call per transcript per critic | **Yes**                                           |
| MathTutorBench                                         | Expertise vs pedagogy, single turn        | Reward model separates expert from novice                            | ~$35 per model, or GPU                 | No                                                |
| TutorEval                                              | Explanation quality against key points    | GPT-4 vs human grades released                                       | ~834 judge calls                       | No                                                |
| Scripted simulated learners                            | Multi-turn behaviour against seeded state | Weak: prompted simulators poor, near-zero misconception faithfulness | ~2 calls per turn                      | **Yes** (only if the simulator passes validation) |
| Blinded expert pairwise review                         | Holistic pedagogy                         | Gold standard in LearnLM                                             | Expert hours                           | Yes                                               |
| Learner-outcome RCT                                    | Learning (unassisted, delayed)            | The only direct evidence                                             | Real learners, weeks                   | Yes                                               |

---

## 4. Recommended small suite for the five arms [rec]

These are my working definitions of the arms. [Decide the evaluation suite and success criteria for adaptive teaching](https://github.com/usemoko/moko/issues/132) should confirm them.

1. **Static generic:** today's `TEACHING_SYSTEM_PROMPT`, unchanged.
2. **Static expert:** a hand-authored, domain-tuned teaching prompt, fixed.
3. **Dynamic persona:** a persona rendered at creation from the learner profile and scope, with no structured policy.
4. **Dynamic policy:** a structured teaching policy generated at creation, with the persona rendered from it.
5. **Dynamically updated policy:** arm 4, plus policy updates on triggering events.

Each layer exists to isolate one contrast: 2 vs 1 tests expertise, 3 vs 2 tests persona, 4 vs 3 tests structure, and 5 vs 4 tests updating.

### L0 — Deterministic metrics (every run; free)

- Calls, tokens and latency as in §1.8.
- **Leak rate:** Prepared solution content appearing before submit or reveal. This is Moko's version of MRBench "Revealing of the answer" and MathDial Telling@k.
- Hint-before-request rate.
- Policy-event count and size.
- Assert that ordinary turns make no extra calls.

### L1 — Scripted simulated learners (every policy or prompt change)

- **Scripts:** about 12, eight in the distributed-systems domain (for example a stale reads / replication lag misconception, or confusing consensus with replication) and four in one nontechnical domain (for example essay argument structure).
- **Each script is an explicit learner state:**
  - profile facts and stated preferences ("just explain", "quiz me first")
  - known prerequisites
  - one seeded misconception with an _incorrect worked attempt_
  - which tutor moves should flip it
  - one mid-dialogue event that should trigger a policy update in arm 5, such as repeated Assisted attempts or the learner overriding a preference
- **Simulator gate:** before any arm is scored, run each script's targeted, misaligned and generic feedback probes (the Selective Flip Score protocol). Drop or rewrite scripts whose simulator flips under misaligned or generic feedback.
- **Metrics:**
  - Success@k on the misconception, using a deterministic check against the expected correct claim where possible.
  - Telling@k / leak.
  - Whether stated preferences were honoured.
  - For arm 5, whether the update fired on the event and changed later turns.
- **Size:** 5 arms × 12 scripts × ~10 turns ≈ 600 tutor turns + 600 simulator turns per run. Two or three seeds per script are worth adding because simulators are noisy.

### L2 — Calibrated pairwise LLM judge (per release candidate)

- **Rubric:** five MRBench dimensions (Mistake identification, Mistake location, Providing guidance, Actionability, Tutor tone) plus LearnLM's two adaptation critics (adapt to goals and needs, adapt to level). Each dimension is a narrow prompt with privileged references: the seeded misconception, the Prepared solution and expert key points.
- **Contrasts:** pairwise transcript comparisons on the four adjacent contrasts, run in both orders, with a judge from a different model family than the arms. This comes to about 4 × 12 × 2 = 96 comparisons per dimension group.
- **Calibration, once:** two people label about 50 transcript pairs or turns with the MRBench guidelines. Keep a dimension only if judge-human agreement approaches human-human agreement. Prior evidence says guidance-type dimensions are most likely to fail this.

### L3 — Blinded expert spot check (per milestone)

About 10 to 20 transcript pairs per adjacent contrast, rated blind with the LearnLM paired protocol on the same reduced rubric. It serves two purposes: it re-checks the L2 judge, and it catches problems neither L0 nor L1 can see, such as condescension or stereotyping from profile use.

### L4 — Learner outcomes (designed now, run later)

Randomize real learners across arms. Primary outcome: the Independent-attempt success rate on fresh Practice problems opened at least a few days after teaching, which measures delayed transfer. Secondary outcomes: Assisted-attempt rate, skips, and return rate. Effects of the size seen in the field (around 0.15 SD) need hundreds of learners per arm, so L4 is for after the MVP.

### Optional one-off

Run MathTutorBench (about $35) with the static generic and static expert prompts substituted into the config's `system_prompt`, as an external sanity check that "expert" really is better on a public benchmark.

### What this suite cannot claim

L0 to L3 show differences in _tutor behaviour_. A win at those layers is necessary but not sufficient evidence that an arm _teaches better_. In particular, MRBench and MathDial are math-only, so the distributed-systems rubric anchors are our own and unvalidated.

---

## 5. Open points handed to the suite decision

- Thresholds for keeping each layer, for example "arm N must win L2 on the adaptation critics at α with order-consistent wins, at no more than X% token overhead". The sources give no thresholds, so these are a product decision.
- Who labels the L2 calibration set and L3 pairs. Domain experts for distributed systems are not the same people as pedagogy experts.
- Whether the simulator model should differ from the tutor's model family to avoid self-agreement.
- The choice of nontechnical domain.

## Sources

- Maurya, Srivatsa, Petukhova, Kochmar. _Unifying AI Tutor Evaluation._ NAACL 2025. https://arxiv.org/abs/2412.09416, full text https://arxiv.org/html/2412.09416, repo https://github.com/kaushal0494/UnifyingAITutorEvaluation
- Kochmar et al. _Findings of the BEA 2025 Shared Task on Pedagogical Ability Assessment of AI-powered Tutors._ https://arxiv.org/abs/2507.10579
- LearnLM Team. _LearnLM: Improving Gemini for Learning._ 2024. https://arxiv.org/abs/2412.16429
- Jurenka et al. _Towards Responsible Development of Generative AI for Education: An Evaluation-Driven Approach._ 2024. https://arxiv.org/abs/2407.12687
- Macina et al. _MathTutorBench._ EMNLP 2025. https://arxiv.org/abs/2502.18940, https://aclanthology.org/2025.emnlp-main.11/, repo https://github.com/eth-lre/mathtutorbench
- Chevalier et al. _Language Models as Science Tutors_ (TutorEval). 2024. https://arxiv.org/abs/2402.11111, repo https://github.com/princeton-nlp/LM-Science-Tutor
- Macina et al. _MathDial._ EMNLP Findings 2023. https://arxiv.org/abs/2305.14536, repo https://github.com/eth-nlped/mathdial
- Scarlatos, Lee, Woodhead, Lan. _Simulated Students in Tutoring Dialogues: Substance or Illusion?_ ACL 2026. https://arxiv.org/abs/2601.04025
- Do, Sonkar, Sachan. _Simulating Students or Sycophantic Problem Solving?_ 2026 preprint. https://arxiv.org/abs/2605.12748
- Yuan et al. _Towards Valid Student Simulation with Large Language Models._ 2026 preprint. https://arxiv.org/abs/2601.05473
- Scarlatos, Liu, Lee, Baraniuk, Lan. _Training LLM-based Tutors to Improve Student Learning Outcomes in Dialogues._ AIED 2025. https://arxiv.org/abs/2503.06424
- Zheng et al. _Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena._ NeurIPS 2023. https://arxiv.org/abs/2306.05685
- Bastani et al. _Generative AI without guardrails can harm learning._ PNAS 122(26), 2025. https://doi.org/10.1073/pnas.2422633122
- Kestin, Miller, Klales, Milbourne, Ponti. _AI tutoring outperforms in-class active learning._ Scientific Reports 2025. https://doi.org/10.1038/s41598-025-97652-6
- LearnLM Team & Eedi. _AI tutoring can safely and effectively support students: An exploratory RCT in UK classrooms._ 2025. https://arxiv.org/abs/2512.23633
- Chung, Zhang, Kung, Bastani, Bastani. _Effective Personalized AI Tutors via LLM-Guided Reinforcement Learning._ 2026 preprint. https://hamsabastani.github.io/llmRL_doe.pdf
- Adak et al. _Do LLM Tutors Actually Teach? A Process-Centered Synthesis of the Tutoring Loop._ 2026 preprint. https://arxiv.org/abs/2610.15692
