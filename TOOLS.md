# TOOLS

## Build
| Tool | Why | Link |
|---|---|---|
| Next.js App Router | webhook route handlers + site | https://nextjs.org/docs |
| Vercel | deploy, preview URLs, cron | https://vercel.com/docs |
| Supabase (+ supabase-js) | Postgres, realtime for the dashboard | https://supabase.com/docs |
| Vercel AI SDK (`ai`, `@ai-sdk/openai`) | structured output, tools, streaming | https://ai-sdk.dev/docs |
| OpenAI SDK (`openai`) | Nebius is OpenAI-compatible: set `baseURL` | https://github.com/openai/openai-node |
| Linq TypeScript SDK `@linqapp/sdk` | typed client + `webhooks.unwrap()` | https://docs.linqapp.com/channel/imessage/ |
| Standard Webhooks libs | manual signature verification | https://www.standardwebhooks.com |
| Zod | validate webhook payloads and LLM JSON | https://zod.dev |
| Vitest + fast-check | unit and property tests (Matchmaker, Guardian) | https://vitest.dev , https://fast-check.dev |
| Playwright | smoke test of landing/dashboard | https://playwright.dev |
| playwright-cli | screenshots and visual QA from the command line (see `skills/visual-qa.md`) | https://github.com/microsoft/playwright-cli |
| ngrok / cloudflared | local webhook tunnel (backup to Vercel) | https://ngrok.com/docs |
| Gitleaks | secret scan before making any repo public | https://github.com/gitleaks/gitleaks |

## Design
**Start with `DESIGN.md`** (direction "North Pole Terminal") and `skills/README.md` (which skill each window loads).

| Tool | Why | Link |
|---|---|---|
| Tailwind CSS | fast styling | https://tailwindcss.com/docs |
| shadcn/ui | clean components, restyle to our tokens | https://ui.shadcn.com |
| Motion (Framer Motion) | springs, flip, feed transitions | https://motion.dev |
| canvas-confetti | dashboard reveal confetti in red/white/grey (phones use Linq's effect) | https://github.com/catdad/canvas-confetti |
| Doto | dot-matrix display font (OFL) | https://fonts.google.com/specimen/Doto |
| Geist + Geist Mono | UI and log fonts (OFL) | https://fonts.google.com/specimen/Geist , https://fonts.google.com/specimen/Geist+Mono |
| Lucide icons | icons | https://lucide.dev |
| qrcode (npm) | JOIN QR | https://www.npmjs.com/package/qrcode |
| Satori / @vercel/og | OG share image | https://vercel.com/docs/og-image-generation |
| Contrast checker | AA checks on red/white/grey | https://webaim.org/resources/contrastchecker/ |

### Design skills (vendored in `skills/vendor/`)
| Skill | Use | Source |
|---|---|---|
| taste-skill | anti-slop landing page craft | https://github.com/Leonxlnx/taste-skill |
| web-design-guidelines | UI/accessibility review | https://github.com/vercel-labs/agent-skills |
| react-best-practices, composition-patterns | Next.js performance and components | https://github.com/vercel-labs/agent-skills |
| apple-design, emil-design-eng | motion and interaction craft | https://github.com/sickn33/agentic-awesome-skills |
| better-ui, better-typography | polish values, type | https://github.com/sickn33/agentic-awesome-skills |
| playwright-cli | visual QA screenshots | https://github.com/microsoft/playwright-cli |

## AI / agents
| Tool | Why | Link |
|---|---|---|
| Nebius Token Factory | vision on photos (Power-Up) | https://docs.tokenfactory.nebius.com |
| OpenAI audio transcription | voice notes | https://platform.openai.com/docs/api-reference/audio |
| Luxor Agent Cloud | Power-Up: Gift Scout sandbox browser | https://luxor.ai/docs/sandbox/sdk |
| Shelled AI | optional Power-Up build proof | https://app.shelled.ai |
| Linq voice + OpenAI/Grok Voice/ElevenLabs over SIP | stretch: Santa answers a call | https://docs.linqapp.com/channel/voice/llms.txt |
| Devin | the parallel build windows | https://devin.ai |

## Prompting tips for the windows
- Always point the window at `CONTRACTS.md` and its own prompt file. State owned folders and what NOT to touch.
- UI windows: point them at `DESIGN.md` and `skills/visual-qa.md`, and ask for desktop + mobile screenshots in the PR.
- Ask for tests first on pure code (Matchmaker, Guardian).
- Ask each window to end every PR with: what runs, how tested, what is mocked.
- Keep LLM output structured (Zod schema) and pass it through the Guardian before sending.
