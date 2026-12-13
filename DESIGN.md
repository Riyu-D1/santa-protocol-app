# Santa Protocol design direction

## Product feeling

Warm, calm and handcrafted: a paper Christmas workshop rather than a SaaS dashboard. The interface should feel quiet and trustworthy because the product handles private names, phone numbers and wishlists.

## Visual identity

- Light paper/snow canvas with subtle texture and generous white space.
- Ink text with soft grey secondary copy.
- Santa red `#C8102E` is the single accent and is used as a signal: primary action, focus, small status marks. It is not a page-filling colour.
- No gradients, glassmorphism, sponsor badges, clip-art, neon or generic AI visual language.
- Tokens live in `app/globals.css`: `--red`, `--red-deep`, `--snow`, `--paper`, `--ink`, `--line`, `--grey` and related semantic tokens.
- Typography: Doto for wordmark/numbers/status labels, Geist for body, Geist Mono for game codes and command examples.
- Buttons and controls must have clear 44 px touch targets, visible focus and AA contrast.

## Motion and 3D

The Elf Workshop is the signature scene. It is a warm procedural React Three Fiber room with elves, workbenches, envelopes and soft firelight. It reflects real public-safe game beats rather than private content.

Rules:

- Preserve the 3D scene in `app/live/_components/workshop/`.
- Keep the static/2D fallback and honour reduced-motion preferences.
- Do not load third-party trackers or remote assets for the scene.
- Keep performance reasonable on phones; visual richness must never block comprehension.
- The scene must still render under the production CSP.

## Copy and tone

British English, warm but concise. Text-message copy follows these rules:

- at most two sentences per bubble;
- at most one approved emoji from `🎅 🎁 🤫 ✅ 🎄`;
- no markdown formatting;
- no unnecessary exclamation;
- long replies end with how to get help or leave;
- privacy and compliance wording is plain and specific.

The product never pretends a human is writing. Agent names are playful explanatory labels, not deceptive identities.

## Privacy expressed visually

- Public pages show counts and first names only where the spec permits.
- Never display full or masked phone numbers, player UUIDs, private message text, AI photo descriptions, or hidden pairs on unauthenticated surfaces.
- Finished pair visibility is hidden by default and appears only after explicit host opt-in.
- Empty states are honest. Demo surfaces are labelled DEMO; no invented live activity.

## Landing page

The landing page must make the channel clear: ordinary text messages on iPhone and Android, not iMessage-only. The JOIN action includes a compliant opt-in disclosure directly underneath and links to Privacy and Terms. QR/sms conveniences must always have a copyable fallback because `sms:` URI handling differs across devices.

## Admin

The admin surface is operational, not theatrical: provider health, queues, failures and retention controls. It masks handles, does not list game codes, and uses the same restrained visual system.
