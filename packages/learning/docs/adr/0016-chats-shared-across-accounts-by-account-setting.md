# Sibling chats are shared across model accounts only by a per-account setting

A chat in a **Project** can search and read the Project's other chats. Those chats may have been held with a different model account, so reading them would send their text to a provider that never saw it.

By default a turn sees only sibling chats whose replies all came from the current account: that text already went there. Chats held with any other account are hidden; the turn is told only how many there are, so the tutor can point the learner to the setting. Each account has a "Reads other accounts' chats" setting, off by default, offered once when the account is connected and changeable any time in Settings → Accounts. Turning it on makes every sibling chat in every Project available to that account.

## Considered options

- **Ask per Project, like grounding confirmations.** Precise, but most learners use one account, and each new Project would prompt for something that protects nothing.
- **Treat filing a chat into a Project as consent.** Filing is about organisation, not about which provider sees the text.
- **Never share across accounts.** Switching models would silently lose a Project's history.
- **One setting per account, asked at connect (chosen).** One informed decision per recipient, reversible, and no prompts mid-turn.

## Consequences

- This consent differs in shape from grounding and reuse confirmations, which stay per Project. Don't "harmonise" one to the other without revisiting this decision.
- Turning the setting off applies from the next turn; text already sent can't be recalled, and the prompt says so.
- A chat with no replies yet counts as held with no account, so it is shared only when the setting is on.
