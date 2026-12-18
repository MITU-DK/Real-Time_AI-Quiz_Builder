# QuizArena UI direction

Reference check (Kahoot, Gimkit, Wayground/Quizizz, 2026-12-18): this category is flat saturated colour, thick shapes, big
friendly type and huge tap targets, with no soft grey SaaS cards. The old UI used white cards, pale blue, Inter/Outfit and
emoji icons in a small centred column.

## Concept: a game-show arena, with one signature element
Live screens are full-bleed colour (ink and violet) with huge type. The teacher dashboard is calm paper. The one memorable
element is the **PIN and score as scoreboard tiles**: each digit sits in its own ink tile with a light seam, so the PIN,
the timer and scores read like arena signage. Everything else stays quiet and disciplined.

## Tokens
- Ink `#17143A` (text, outlines, live background) · Violet `#5B3DF5` (primary action) · Paper `#F1EFFE` (dashboard page)
- Sun `#FFC933` (highlight, points, the "go" button on live screens)
- Answers: coral `#F0475A`, sky `#2F7BFF`, amber `#F5A300`, mint `#1FB86B` (always with a letter, never colour alone)
- Type: Bricolage Grotesque (display, 700-800) and Figtree (body, 400-700). Sentence case everywhere, no all-caps labels.
- Shape: controls 14px radius, panels 24px; 2.5px ink outline plus a hard offset shadow (0 4px 0 ink) on primary panels and
  buttons only; flat outline for secondary items. Buttons press down into their shadow.
- Icons: lucide-react, never emoji. Motion: answer tiles pop in once when a question opens, buttons press, nothing else.

## Layout
- Teacher pages: full-width top bar; content up to 1200px using real columns (quiz grid of 3, draft as numbered cards with
  a sticky action bar so Save and Discard are always visible).
- Player phones: the answer tiles fill the lower 60% of the screen in a 2x2 grid; question in a sticker panel on top.
- Host and projector: question fills the screen, answer blocks in 2x2, timer as a big tile top right.

## Self-review against the generic defaults
- Purple/yellow chunky is this genre's own vocabulary, so it is kept, but identity comes from the scoreboard tiles and hard
  shadows, not from a gradient. No cream-and-terracotta, no black-and-acid-green, no hairline broadsheet, no eyebrow labels.
- Rejected: glass/gradient washes, identical rounded white cards, emoji headings, spaced "A · B · C" meta strings.
