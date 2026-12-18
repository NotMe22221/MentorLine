# Public repo checklist

The rules require a **public** GitHub, GitLab or Bitbucket repo with an **open-source license that is
detectable and visible at the top of the repo page** (the About section). This repo ships with an MIT
[LICENSE](../LICENSE).

Do these yourself; nothing has been pushed or published.

## Licence

- [ ] `LICENSE` is at the repo root and named exactly `LICENSE` (GitHub detects it there)
- [ ] Optionally replace "The MentorLine authors" in `LICENSE` with your name or team name
- [ ] After pushing, the repo's About sidebar shows **MIT license**. If it doesn't, check the file name and that
      the text is the unmodified MIT text
- [ ] `package.json` says `"license": "MIT"` (it does)

## Secrets and personal data

- [ ] `.env` is **not** committed (`git status` should never list it; `.gitignore` covers `.env*` except `.env.example`)
- [ ] `.env.example` holds placeholders only (a test checks this)
- [ ] No database files committed (`data/`, `*.db` are ignored). They can hold mentor names and issue summaries
- [ ] Scan history before going public: search for `sk-ant-`, `AC` followed by 32 hex characters, your auth
      token, your phone number and your email. If a secret was ever committed, **rotate it** (deleting the
      commit is not enough)
- [ ] No real participant names, phone numbers or issues in `sim/transcripts`, tests, screenshots or the video
      (no sample data ships; test inputs live only in `test/` and `sim/transcripts/`)
- [ ] Screenshots don't show the Twilio Console with account SIDs, tokens or billing

## Contents judges need

- [ ] README explains what it does, who it's for, and how Twilio and Claude are used
- [ ] Setup steps work from a fresh clone: `npm ci`, `npm test`, `npm run sim`
- [ ] [INTEGRATION_STATUS.md](INTEGRATION_STATUS.md) is current: every row you tested on a real call says so
- [ ] The phone number for judges is in the Devpost submission form (and optionally in the README)
- [ ] Architecture write-up linked ([ARCHITECTURE.md](ARCHITECTURE.md)), optional but listed by the rules
- [ ] The repo explains what was built during the submission period (started Dec 17, 2026; the period opened Dec 1, 2026)

## Hygiene

- [ ] `npm test` passes on a clean clone
- [ ] `npm audit` reviewed
- [ ] Third-party content: only open-source npm packages under their own licences; no third-party logos, music
      or trademarks in the repo or video beyond naming the services used
- [ ] Repo description, e.g. "AI phone line that routes hackathon help requests to volunteer mentors (Twilio ConversationRelay + Claude)"
