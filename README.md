```text
  ,_,
 (o,o)  < oh, hi
 {"""}
 -"-"-
```

# Moko

Moko is a learning harness for your desktop. It turns a model account you already have into a tutor that teaches through practice, and it keeps an honest record of what you've actually shown. It runs on your computer and talks to the model through your own subscription or API key.

![Moko's home screen, with two Projects and recent chats](docs/images/readme/home.png)

## Why Moko

Learning platforms curate resources and put them behind a paywall. Most of what you need is already on the internet, scattered across docs, papers, old blog posts and forum threads in obscure corners. The hard part was finding it, putting it in order and knowing what to do next.

LLMs can do that work now. A small agent can sit with you, find the material, put it in order and fit it to you, so you spend your time on the learning itself, whether you're going from zero to one or from one to a hundred.

Today's agent harnesses can already do this, but they aren't built for learning. There are excellent teaching skills to plug into them, like Matt Pocock's skills and Jane Street's Socratic tutor. What's missing is the structure that holds learning together over weeks: goals, practice, an honest record of what you've shown, and a plan that changes as you do.

Moko is that structure. It works as a **mentor**. It also helps you work out what you need when all you have is a vague aim, such as getting a job or picking a first programming language that fits your interests, and it does this without spoonfeeding you. It's focused on teaching programming first, because that's where checking someone's work is clearest.

## Why a harness

A chat window answers questions. Moko wraps the model in structure that learning needs:

- **Projects** hold a goal and every chat, source and attempt toward it, so the tutor picks up where you left off.
- **Practice problems** have a hidden prepared solution. Moko offers graded hints before any answer, and the solution stays hidden until you submit or reveal it. Each attempt is recorded as Independent or Assisted, based on the help you took.
- **Code runs for real.** With code execution set up, tests decide whether an answer passes, not the model's opinion.
- **Prediction checks** ask you to say what code will do before running it.
- **The record stays honest.** What Moko says you've shown is cited to your attempts. It never claims mastery, gives percentages or schedules reviews.
- **Teaching adapts by rule.** A small teaching policy (problem guidance, explanation order, first hint, check questions, explanation depth) adjusts per concept from your attempts. You can see and override every setting.
- **Your data stays local.** Chats, attempts and your learner profile live in a local database. Only the turn you send goes to the account you picked.

## A look around

### Your current chat

Working through a Two Sum variant with repeated values in **Coding Interview Preparation**. The tutor traces the algorithm step by step, and cites the Project source it used.

![A chat walking through pairs and seen-index bookkeeping for repeated values](docs/images/readme/current-chat.png)

### The Teaching panel

Every chat can open the Teaching panel. It shows how Moko is teaching in this Project and lets you change it. "Moko decides" leaves a setting to the adaptation rules, and picking a value pins it until you remove it.

![The Teaching panel beside a chat, listing problem guidance, explanation order, first hint, check questions and explanation depth](docs/images/readme/teaching-panel.png)

### Project overview

A Project page shows the goal and your progress, a "Where you left off" recap with a one-click way back in, and the Project's chats.

![The Coding Interview Preparation Project page](docs/images/readme/project.png)

### Pushing back

Saying "still doesn't make sense" gets a sharper answer, not the same one again.

![A chat about why people learn Go, with a clearer second answer after pushback](docs/images/readme/chat-go.png)

### Beyond interview prep

Projects work for any applied skill. Here it's live-coding music in Strudel.

![A Learn Strudel chat with a drums, bass and melody pattern](docs/images/readme/chat-strudel.png)

### How Moko always teaches

The tutor's fixed rules are written down in Settings, next to your learner profile.

![Settings showing the learner profile and the rules Moko always follows](docs/images/readme/how-moko-teaches.png)

## Accounts

Connect a subscription (Codex/ChatGPT, Claude, Kimi) or an API key (OpenAI, OpenRouter, Groq, DeepSeek, xAI, Google, Mistral, Together). Switch models per chat from the composer.

## Roadmap

Moko is built for self-directed adults learning an applied technical skill, coding first. Each step below keeps the same promise: you do the work, and Moko only says you've shown something when your attempts show it.

**Now**

- **Finish the first desktop learning experience**: going from a goal to a first practice session and a useful return, including picking up after switching models. Verify it end to end on every release platform.
- **Layered Suggested paths.** You can opt in to set a direction for a Project. A short diagnostic, grounded in current sources, drafts a map of milestones. The map shows where you stand: what you've shown, what you've moved past and what's open next. This also covers real repo work in Projects with a folder.

**Next**

- **Measure the teaching.** Run the evaluation suite that compares a static tutor with the adaptive one, so changes to teaching rest on results.
- **Language and accessibility needs** in the learner profile, so explanations fit how you read and work.
- **More platforms**, starting with a native Windows ARM build.

**Later**

- **Voice tutoring**: talk through a problem hands-free, with the same practice and the same record.
- **A mobile companion** for quick returns: where you left off, a short problem, a prediction check.
- **Editor integration**, so Repo mode work happens where your code already lives.
- Better matching when a chat is filed into a Project, using local embeddings.

**Long term**

Moko grows from programming to other skills you learn by doing, such as designing UI, building good UX or making music in Strudel, wherever practice can be checked the way tests check code. It stays a desktop app that keeps your data on your machine and teaches through the model account you already pay for. Your learning record stays private and exists to help the tutor teach you. It's never a credential or a score. Moko stays free and open source: you pay only your model provider.

**Not planned:** generated courses or lesson content, mastery scores, streaks, review schedules, a tutor that writes your code for you, or running on local models instead of a hosted account.

## Development

Moko is a Tauri desktop shell (`crates/shell`) around a React GUI (`gui`) and a local Node agent (`packages/agent`), with the learning model in `packages/learning`.

```sh
pnpm install
pnpm dev:gui     # builds the agent and opens the desktop app
pnpm ready       # lint, type-check, test and build everything
```

Before working on the UI, read [DESIGN.md](DESIGN.md). Domain terms are defined in [GLOSSARY-MAP.md](GLOSSARY-MAP.md), with the learning terms in [docs/learning/GLOSSARY.md](docs/learning/GLOSSARY.md).

## License

[MIT](LICENSE)
