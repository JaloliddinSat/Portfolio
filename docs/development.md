# Development notes

## Résumé admin

`/admin/` provides a private résumé uploader. The Cloudflare Pages project needs:

- `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET` encrypted secrets
- an R2 bucket binding named `RESUMES`

Uploaded PDFs are stored at `resume/resume.pdf` in R2. The public résumé address,
`/resume`, serves that object when available and falls back to the checked-in PDF.
The older `/resume/resume.pdf` address serves the same file.

The signed-in admin page also controls Floating ASCII site-wide. The setting is
stored in `settings/site.json` in the existing R2 bucket and defaults to off.
Disabled pages contain no effect UI or asset references; effect asset requests
return 404. Changes apply to new page loads. Storage failures keep the effect off.

Characters start spawning once the grid section reaches halfway up the viewport,
while the upper half still shows the hero. They remain confined below the grid
boundary, and activation persists if the visitor scrolls back up.

Animation settings in admin also control rotation (0–4×), scale (0.25–3×),
the total character limit (0–500), and an edge spawn width (20%, 40%, 60%,
80%, or 100% of the top edge). For example, 20% uses the outer 10% on each
side and leaves the middle 80% empty. Saving these controls preserves the public
enable switch. Reload the portfolio or private debug preview to apply changes.
Existing settings keep the original defaults: 1× rotation, 1× scale, 240
characters, and full-width spawning.

Cursor gravity controls include strength (0–3000 px/s², default 0/off), influence
radius (0–2000 px, default 300), falloff exponent (0.25–6, default 2), and maximum
speed (0–600 px/s, default 600). Dark theme attracts; light theme repels. Inside
the radius, acceleration scales by `(1 - distance / radius)^falloff`, softened
within 24 px of the cursor. A higher exponent concentrates influence nearer the
cursor; at half the radius, exponent 2 gives 25% strength. Strength or radius 0
skips force calculations. Speed caps include spawns, throws, and collisions;
speed 0 stops travel but allows manual dragging and rotation. Forces ignore the
hero, a cursor outside the window, and the particle being dragged. The private
debugger reports the saved force configuration alongside existing timing data.

Dark-theme attraction also uses a per-character pass-through cooldown. Within the
release distance (default 40 px, configurable 0–500 and capped at the influence
radius), attraction pauses for at least the cooldown (default 1 second, 0–10).
It resumes only after the character is 1.5× the release distance away. Slow
characters inside the release zone receive an outward escape speed (default
100 px/s, configurable 0–600), capped by maximum speed; faster characters retain
their momentum. A slowdown after a collision can trigger another nudge while
inside the zone. Release distance 0 disables pass-through; nudge 0 keeps only
the cooldown. Light-theme repulsion is unchanged.

The cursor idle timeout (default 2 seconds, configurable 0–60) switches off all
cursor forces in dark theme, including escape nudges, once the pointer stops
moving. Characters keep their velocity and collisions; dragging still works.
Real pointer movement restores attraction, subject to per-character cooldowns.
Clicks at the same position, scrolling, and duplicate pointer events do not
restart the timer. Timing uses wall-clock time, including background pauses.
Set 0 to disable the timeout. Light-theme repulsion remains active while idle.

Grid glow has an independent `gridContentGlowMultiplier` setting (0–1, default
0.25) in admin. When the pointer overlaps a content hitbox, both background and
card-local glow brightness use this multiplier; empty space stays at 1×. A value
of 0 hides the glow over content, and 1 disables dimming. This works in both
themes with floating ASCII disabled. The main glow and physics share
`content-hitboxes.js`: cards use full rectangles, standalone text uses line
rectangles, and images/videos use their bounds. Glow geometry is cached and
invalidated on resize, font readiness and content size changes; scrolling and
hero transitions update the pointer overlap without a continuous animation loop.

Gravity dimming is independently controlled in admin (enabled by default,
multiplier 0.25, range 0–1). When the cursor overlaps the shared content map,
both dark attraction and light repulsion use this strength multiplier; escape
nudges scale with it too. A multiplier of 0 disables cursor forces over content,
and 1 preserves full strength. Empty space retains full strength. The glow
brightness setting does not change the gravity multiplier.

The public portfolio has no ASCII menu switch. The admin site-wide control
remains authoritative, and reduced-motion preferences still suppress the effect.
Old visitor toggle preferences are ignored on the public page. A comparison
switch remains available only in the authenticated debug preview.

Cursor gravity is split into **Light theme — cursor repulsion** and **Dark theme
— cursor attraction** in admin. Strength, radius, falloff and maximum speed are
independent. Old shared settings initialize the new light controls on first
load; saving one theme does not change the other. Idle cutoff and pass-through
settings remain dark-only; gravity dimming continues to affect both themes.

**Post-release force cooldown** is shared across themes (default 1.5 seconds,
range 0–10). Each dropped or thrown glyph ignores all cursor forces, including
escape nudges, until its release deadline. Normal movement, collisions, spin
and the active theme's speed limit continue. Switching themes during this
period does not bypass immunity. Set 0 for immediate cursor influence.

Throw velocity uses a fixed 32-sample ring of client coordinates (768 bytes),
reused across drags. Moves record samples in constant time; release alone scans
up to 32 samples to estimate recent direction and speed. Duplicate stationary
events do not erase momentum. A brief pause preserves the fling, then throw
speed fades smoothly from 80 to 260 ms of stillness, allowing deliberate placement.
Scrolling never contributes velocity. Cancellation releases without a fling.
The private debugger shows the last release velocity and sample count.


### Signing in

`/admin/`, `/courses/` and `/closet/` share one sign-in, which lasts 8 hours. Wrong
passwords are limited in `functions/_lib/sign-in-limit.js`: five per network, then one
every 15 minutes until a day passes without any. The right password clears them.

- Tries are kept in R2 under `sign-in/`, keyed by a signed form of the address. An IPv6
  network counts as one. Each try is taken before the password is checked, with a
  conditional write, so many at once can't get past the limit. Without R2, nobody signs in.
- To let yourself back in sooner, delete the files under `sign-in/` in the bucket.
- It can't stop slow guessing from many networks. A long password does that.

## Course planner

`/courses/` is a private degree planner behind the same admin sign-in. The page
itself holds no personal data: the plan is saved to `courses/plan.json` in the
`RESUMES` R2 bucket through `GET`/`POST /api/admin/courses`, which needs a valid
admin session and a same-origin request, and validates the shape
(`functions/_lib/course-plan.js`). With nothing saved, the page starts from an
empty Sequence 3 (Fall 2025). Export and Import move the plan as JSON.

- `courses/programs.mjs` holds the public requirement data: the BMath degree,
  co-op, and the Computational Mathematics, Statistics, C&O and Applied Math
  (Scientific Computing) majors, plus course titles and rough prerequisite hints.
- `courses/plan-engine.mjs` checks a plan against them. A term's courses are
  done, in progress or planned from today's date (Fall is Sep–Dec, Winter
  Jan–Apr, Spring May–Aug). Inside one program a course counts toward one
  requirement; different majors may share a course. Cross-listed codes count as
  each other, PD courses and grades under 50% carry no units, and anything that
  isn't a course code is a placeholder (a "non-math" one counts as non-math units).
- The allocation is greedy, so it is a planning aid, not an official audit.
- Averages (`computeAverages`): CAV over every graded course, MAV over math
  subjects, and one per subject (CSAV, STATAV…), each course weighted equally.
  PD courses and placeholders are left out; failed grades count. The top of the
  page shows CAV, MAV, math subjects and other subjects with two or more grades;
  the Grades panel shows them all.

Tests: `node tests/course-plan.test.mjs`.

## Closet

`/closet/` lists the clothes I own and the ones I still want, behind the same
admin sign-in. Each is a name and a pasted picture.

- The list is saved to `closet/closet.json` in the `RESUMES` R2 bucket through
  `GET`/`POST /api/admin/closet` (`functions/_lib/closet.js`).
- Pictures are shrunk in the browser to 900 px, sent to
  `POST /api/admin/closet/images` and stored under `closet/images/`. Reading one
  needs the admin session too. Saving the list deletes pictures that nothing has
  used for a day.

- `closet/kinds.mjs` lists the types a piece can be, their icons, and which part
  of an outfit each fills (hats, belts and bags fill none). It also sorts the lists
  into sections: Tops, Jackets, Bottoms, Shoes and Extras.
- Each piece can suit any of three styles, picked by hand and saved as `styles`:
  Casual, Business casual and Business formal (`STYLES` in `closet/outfits.mjs`).
  The row at the top narrows all three tabs to one. Pieces without a style only
  show under Any, and "Pick styles" goes through them one by one.
- Each piece can have the seasons it's worn in, saved as `seasons`. Until someone
  picks, it is `null` and the page goes by the type. An empty list keeps it out of
  outfits. "Not for winter" under an outfit takes one piece out of that season.
- A piece on the Missing list can have the pages it's sold on, up to ten, saved as `links`.
  Its card then has a "Shop" button, which lists the shops when there are more. `closet/link.mjs` finds the address in what was pasted, and the
  server only takes `http` and `https`. It stays with the piece after "Got it".
- "Show missing clothes" on Clothes lists the Missing ones among them, faded in a dashed
  frame. They stay on the Missing list.
- "Shopping notes" on Missing keeps one note for each type, saved as `notes` (type to text)
  in the same file. They save as they're typed. A page from before there were notes sends
  none, so the server then keeps the ones it has.
- Pieces used to have one `brand` and one `link`. Both the page (`upToDate`) and the server
  still take those and turn them into lists.
- "Crop" on a picture opens the crop box (`closet/crop.mjs`). A picture pasted just
  now is cut from the full-size original; a saved one from its saved copy, since the
  original isn't kept. The colour is worked out again unless it was changed by hand.
- `closet/colour.mjs` finds a piece's colour: the average, in CIELAB, of the
  middle half of its picture. The plain background is traced in from the edges and
  left out. The colour is saved with the piece and can be changed by hand.
- The colour of a picture is that of most of the clothes in it (`clothesColour`), without the
  background, prints or stripes.
- Pressing the colour on a picture offers others for the clothes (`closet/recolour.mjs`). The
  plain background is traced in from the edges and that turned around, so what's left is the
  piece. Nothing is laid over it: each pixel is taken apart into the cloth's colour, the light
  on it and any shine, and put together again with the new colour. Folds and seams get as
  dark as they would in that cloth. Prints and stripes that clearly have another colour stay.
  Along the outline the cloth and the background are worked out from either side and mixed
  again, which keeps it smooth in compressed pictures. Without a plain background, what looks
  like the clothes changes.
- Until the piece is saved it can be changed again from the original. What's saved is the new
  picture, and the old one is deleted.
- A piece can have up to ten brands, saved as `brands`. `closet/brands.mjs` lists the ones
  offered when adding a piece. A typed brand is saved as text, and shows its logo if it's on the list. To add a logo, put a
  one-colour SVG, cropped tight, in `assets/brands/` and list it with its width
  divided by its height.
- `closet/theme.mjs` is the main page's theme switch. It also changes the tab icon, the
  same hanger as `closet/icon.svg`, between `favicon.svg` and `favicon-light.svg`.
- It can be added to a phone's home screen as its own app: `closet/app.webmanifest`
  names it and keeps it to `/closet/`, so it needs no address of its own. The icon is
  `closet/icon.svg`; after changing it, run `sips -s format png -z 180 180
  closet/icon.svg --out closet/icon-180.png` (and 192, 512) and raise the icons' `?v=`.

The logos are cropped and drawn in one colour. H&M, Uniqlo, Zara, Nike, Adidas,
Jordan, New Balance, Puma, Under Armour, The North Face, Reebok, Fila and Dior come
from [Simple Icons](https://simpleicons.org) 16.42.0 (CC0). The rest come from
Wikimedia Commons, marked public domain or CC0, except
[Gap](https://commons.wikimedia.org/wiki/File:GAP_Logo.svg) (Gap Inc.,
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0)). They are still
their owners' trademarks and only label the clothes here.

### How it looks

The clothes are the design. Pictures are multiplied onto a tile, and a
shop's plain pale grey background is made white first, so it disappears (`whiten` in
`recolour.mjs`). Only the background is, or off-white clothes would be washed out. New
pictures are saved that way, and `evenOut` in `closet.js` shows older ones from a copy. The dark theme keeps a light tile, since dark clothes would vanish
without it. Everything else is neutral, and each screen has one solid button.

It's made for a phone first:

- The sections and the main button float at the bottom, where a thumb is. The main
  button is Add, or Shuffle on Outfits. What's rarely used is at the top or the end.
- Long lists in the add and edit sheet (type, brand) stay folded until they're needed.
  The colour, Crop and Replace sit on the picture they belong to.
- A piece in an outfit is two buttons: press the piece to pick another for its place, or
  its pin to keep it. One "Not for winter" button serves all of them, and turns the pins
  into minuses until one is pressed.
- The other pieces come up in a tray that covers nothing of the outfit: one row at the
  bottom of a phone, and over the ranked list from 1080 px wide. It doesn't darken the
  page and stays open after a press, so pieces can be tried on and compared. Pressing
  another piece of the outfit shows its options, and pins still work.
- One choice out of a few slides a filled shape to it. Any number of choices each
  fill in by themselves. Those two never look alike.
- From 1080 px wide, the ranked list stands beside the outfit it changes.
- What explains or suggests stays out of the way: the colour wheel is folded under the
  verdict, a swap only shows when one helps, and "Worth adding" comes last.

The rules behind that:

- [Hoober on holding phones](https://www.uxmatters.com/mt/archives/2017/03/design-for-fingers-touch-and-people-part-1.php):
  about three in four touches are a thumb, people switch grips, and the corners are
  the least accurate. So content is in the middle and secondary controls at the edges.
- Apple's guidelines: [tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)
  are for moving between sections, not for actions, so the main button stands beside
  the bar. [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)
  need 44 points to press and a pressed look. [Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets)
  can be swiped away, and one that leaves the page usable shouldn't dim it.
- Nielsen Norman Group: [sheets](https://www.nngroup.com/articles/bottom-sheet/) also
  need a visible close button and must close with Back.
  [Minimalism](https://www.nngroup.com/articles/aesthetic-minimalist-design/) means
  leaving out what doesn't help, not hiding what does.

### How it moves

Motion only shows what a press did. The timings are variables at the top of
`closet.css`; `MOVE` and `ARRIVE` in `closet.js` repeat two of them.

| What | Time | Curve |
| --- | --- | --- |
| A press: the button shrinks a little | 80 ms in, 240 ms back | arrive |
| Colour changes | 160 ms | ease-out |
| Something sliding to a new place | 260 ms | `0.2, 0, 0, 1` |
| The sheet opening, then closing | 300 ms, 200 ms | `0.05, 0.7, 0.1, 1`, then `0.3, 0, 0.8, 0.15` |
| An outfit from the list growing into the board | 340 ms | `0.2, 0, 0, 1` |

- [Nielsen Norman Group](https://www.nngroup.com/articles/animation-duration/): about
  100 ms for small feedback, 200 to 300 ms for large changes, longer arriving than
  leaving, and subtler the more often it's seen.
- [Material](https://github.com/material-components/material-components-android/blob/master/docs/theming/Motion.md):
  the three curves, for moving, arriving and leaving.
- [Emil Kowalski](https://emilkowal.ski/ui/7-practical-animation-tips): scale a pressed
  button to about 0.97, and never grow anything from nothing. Here it's 0.96 for
  buttons and 0.98 for tiles, which move further for the same scale.
- [Apple](https://developer.apple.com/design/human-interface-guidelines/motion): never
  make someone wait for an animation. Shuffle can be pressed as fast as you like: each
  tile keeps its old picture until the new one has loaded and faded in over it.
- With [reduced motion](https://www.w3.org/WAI/WCAG21/Understanding/animation-from-interactions.html)
  on, nothing travels, turns or grows. Colours and fades stay.

Elements stay in the page while what's in them changes (`fill`, `tileOf`, `cardOf`),
because a replaced element can't animate from where it was. Both sheets share
`setUpSheet` for Back, Escape, a press outside and pulling down. Closing the sheet with
changes offers "Keep editing" instead of asking first.

### How outfits are picked

The season decides the layers, and which pieces can be used: those it was picked
for, or whose type suits it when no seasons were picked (`SEASONS` and `seasonsOf`
in `closet/outfits.mjs`). It starts on the current one, north of the equator:

| Season | Layers | Types left out unless picked |
| --- | --- | --- |
| Winter | jacket or coat, sweater or hoodie, shirt | shorts, sandals |
| Spring | shirt with a sweater, a hoodie or a jacket | coats, shorts, sandals |
| Summer | shirt | sweaters, hoodies, jackets, coats, long sleeves, sweatpants, boots |
| Fall | sweater or hoodie over a shirt, sometimes with a jacket or coat | shorts, sandals |

Winter leans towards coats and boots, and summer towards shorts, when the colours
are about as good. If a layer is missing from the closet, it wears the rest and
says what to add. A sweater, hoodie or jacket picked for summer is worn over a shirt
now and then. These season rules are my own judgement.

The style decides which pieces can be used, and changes the rest:

| Style | Layers | Colours |
| --- | --- | --- |
| Casual | the season's | takes more strong colour |
| Business casual | the season's | strong colours cost more |
| Business formal | always a blazer over a shirt, and a coat in winter | strong colours cost the most |

A sweater or hoodie overshadows the shirt under it (`overshadows`), so that shirt can be
of any style and season, as long as it has one season. A jacket comes off indoors and a
blazer is open at the top, so the shirt under those has to fit by itself. "Not for
winter" isn't offered on an overshadowed shirt, because its seasons don't matter there.

A blazer goes where a sweater does, but the shirt under it shows, so that shirt
counts in full. A blazer and pants of the same colour are a suit and match
perfectly. Business formal also takes points off for anything but a suit and for a
shirt that isn't clearly lighter than the blazer, and lets dark shoes and coats go
with a dark suit, except brown with black. It needs a blazer all year, so in summer
it wears one without picked seasons unless another was picked for summer.

It takes a random piece for the layer that shows (sweater, hoodie or shirt), adds
the rest one at a time keeping the best combinations, then picks one of the best.
A shirt under a sweater or hoodie barely shows, so its colour counts for little. A
pair of colours is scored on hue (closer is better, and it matters less when either
is neutral) and on light/dark contrast; neighbouring pieces weigh more. All one
colour, several loud colours, and near misses such as navy with black lose points.
The one rule that isn't colour: dress shoes or a blazer with a hoodie, sweatpants or
shorts.

That random pick is behind "New outfit". The list of best outfits (`rankOutfits`)
instead scores every outfit there is, highest first, always with the kept pieces.
Outfits that only differ in an overshadowed shirt count once, and equal scores take
turns with the pieces. Above 60,000 possible outfits, only the best unfinished ones
get the next piece; that gave the same list as scoring everything on random closets
of up to 78 pieces. Picking a season or style shows the best outfit first, and
picking one from the list moves it up.

"Include missing clothes" adds the Missing list to what outfits are made of (`pool` in
`closet/closet.js`). Turning it on shows the best outfit with a missing piece in it. Those
pieces have a bag on them, and a line under the outfit links to their shops. It's off each
time the page opens, so that by default outfits only use what's owned.

### What it suggests

`closet/advice.mjs` uses the same score, so it can't disagree with the outfits.

- The colour recipe (`recipeOf` in `closet/outfits.mjs`) names the theory an outfit
  follows, from its strong colours and how far apart they are on the colour wheel: all
  neutral, one colour and neutrals (an accent), shades of one colour (monochromatic, up
  to 35 degrees), neighbours (analogous, up to 75), opposites (complementary, from 110)
  or mixed. Pressing the verdict unfolds the wheel. Its angles are CIELAB hues with red
  at the top. Neutrals stay inside the circle, and dots that would overlap move apart.
- The tray for one place (`optionsFor`) lists everything owned for it: what's worn, then
  the rest by the score the outfit would have. Pieces that can't be worn in this season
  or style are last and faded, with the reason, and open their Edit sheet. Changing a
  sweater for a blazer also changes a shirt that could only be worn hidden. A kept place
  stays kept, with the new piece.
- The swap tries every other piece in each place that isn't kept and offers the one that
  adds the most, if that's 3 points or more.
- "Worth adding" adds a piece that isn't there, counts the outfits it would be in that
  score 86 or more, and lists the highest. It does that for the Missing list and for
  common colours of each type (`SHOPS`, my own judgement): at most three of each, every
  idea another part of an outfit and, where it can, another colour. It works in steps of
  8 ms after the outfit is drawn. Pressing an idea opens the Add sheet for Missing.
- "Find the best colour" on Missing compares the colours of one type (`bestColours`), for
  choosing, say, a pair of pants. It counts the different great outfits each colour makes
  over every season the type is worn in, in the picked style. Beside each colour is every piece it makes one with (`partners`: the
  pants for a sweater, the tops for pants), best first, and then the best shoes if they fit.
  Showing only the best outfit hid pieces that do equally well: very dark colours score alike.
  Colours that something owned or on the Missing list already has about are listed apart,
  under "You have or want to buy", with that piece beside them. The rest are "New for you",
  so the first is the best buy. The outfits can use the Missing list as well, whatever the
  switch on Outfits says, and those pieces have the bag on them.
  `MORE_COLOURS` adds to `SHOPS` here.

It only knows colour, type, style and season, not fit, fabric or patterns.

The colour rules come from these. The weights are my own reading of them, not measured:

- [Gray et al. 2014](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0102772):
  outfits rate as most fashionable when their colours match moderately, for both
  men's and women's clothes. It measured people's ratings, not colour distances.
- [Schloss & Palmer 2011](https://pmc.ncbi.nlm.nih.gov/articles/PMC3037488/)
  (summary only): pairs are liked more as hues get closer and lightness contrast
  grows; strongly contrasting hues are liked least.
- [Real Men Real Style](https://www.realmenrealstyle.com/color-wheel-menswear/),
  [Effortless Gent](https://effortlessgent.com/clothing-color-combos/),
  [MR PORTER](https://www.mrporter.com/en-kw/journal/fashion/how-to-wear-bold-colour-770058)
  and [Aquila](https://www.aquila.com.au/style-guide/brown-navy-black-together)
  (search summaries): build on neutrals, let one colour lead, and avoid navy and
  black that are too close in shade.
- [FashionBeans](https://fashionbeans.com/2017/blazer-trouser-separates-combinations/):
  a matching navy suit for the boardroom, and contrast as the safe choice when a
  blazer and trousers don't match.
- [Gentleman's Gazette](https://www.gentlemansgazette.com/business-casual-capsule-wardrobe/):
  business casual is dark solids, earthy tones and pastels, not bold hues.
- [Hugo Boss](https://www.hugoboss.com/uk/boss-men-matching-suits-with-shoes/) and
  [The Knot](https://theknot.com/content/what-to-wear-with-brown-shoes) (search
  summaries): black or dark brown shoes with navy or grey suits, black with black.

Browsers keep these files for hours, so raise every `?v=` in `closet/` together
when any of them changes.

Tests: `node tests/closet.test.mjs`, `node tests/closet-brands.test.mjs`,
`node tests/closet-outfits.test.mjs`, `node tests/closet-advice.test.mjs` and
`node tests/closet-crop.test.mjs`.

## Testing the private pages

For local testing, `npx wrangler pages dev . --r2 RESUMES --port 8788` with a
gitignored `.dev.vars` holding test `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET`.

## Private performance debugging

### Hero scene reveal

On desktop and mobile, the Fairview hero reveals outward through 3D geometry
over 3 seconds from a point on the torso, with a soft, noise-shaped boundary.
The shader uses each splat's horizontal XZ distance from that point in scene space,
independent of camera projection. Distance and noise ignore height, producing a
vertical cylinder that reveals the head and body together. The same model-space
origin follows both scene scales.
Unrevealed geometry appears as sparse monochrome dots; the same draw morphs
them into full-sized, graded splats as the cylinder passes. Dot selection stays
stable, and their tone follows the site theme.
The radius grows through the nearby body and furniture before reaching the
capture's distant background shell. The existing frame driver keeps the mobile
renderer awake through the final frame, then returns to its usual idle behavior.
No extra rendering pass is added during the animation.

Both devices download the complete scene, finish the visibility tree and final
sort, then compile and render the graded scene and active reveal while hidden.
GPU fences yield until that work finishes before starting the animation clock.
The offscreen StepNote renderer initializes near its section so its scene loading
does not compete with the hero intro; its dedicated debug mode still loads at once.
The full-scene poster stays hidden during and after a successful reveal and returns on failure.
Immediate scrolling completes the reveal before the depth transition takes over.
Reduced motion and camera debug mode skip the reveal. Refresh to replay it.

The camera starts almost directly above the body. After loading, it immediately
begins an arc with visible initial motion and a soft landing (3.2 seconds by default). The
colored cylinder reveal starts 250 ms later, so the camera is moving as the head
appears. It lands at the original hero camera position and aim. Mobile transforms the overhead
origin with the scene scale. The same readiness and hidden GPU warm-up gate both
animations; reduced motion skips the camera move as well. Scrolling takes over
immediately, and the normal scroll path resumes after landing. Cursor parallax is applied to
the current camera pose throughout the intro, reveal, and scroll path.
Admin’s **Hero camera & reveal** controls set the A-to-B duration from 1–10
seconds and cylinder growth duration from 0.5–10 seconds independently.
Save, then open the preview to replay the current public settings. The value is
stored independently of animation controls and injected into every portfolio page.
The poster remains hidden after both the reveal and camera movement finish.
Higher angles can expose stretched or sparse peripheral geometry in this capture.

Scrolling down during the intro plays it faster. The camera and reveal read one
virtual clock (`createIntroClock` in `splat-camera-intro.mjs`), so the path,
landing pose and reveal lead are unchanged, and the page itself stays locked.
`HERO_INTRO_BOOST` sets the feel: milliseconds of animation per scrolled pixel
(wheel and touch), the size of a line and arrow key, `drainMs`, which eases
each boost in so a wheel notch never jumps, and `maxPendingMs`, which stops one
flick running far ahead. Upward input does nothing; End finishes the intro.

A scroll still going when the intro ends carries straight on into the page (see
the lock script in `index.html`). Wheel events scroll as soon as the lock is
gone. A swipe whose moves were cancelled cannot start scrolling natively, so the
script scrolls the page for that one gesture and coasts after the finger lifts;
the next swipe is native.

### Private distance cutoff preview

Choose **Tune splat distance cutoff** in admin to open `/?debugSplatCutoff`.
The authenticated preview defaults to the approved 10-unit sphere around the body point
with a hard edge (zero feather). Use the live logarithmic distance slider (1–300 units),
exact numeric distance, and edge-softness control (0–5 units). Both desktop and
mobile use the same model-space distances, independent of camera position.
**Show full scene** bypasses cutoff for comparison; **Replay intro** reloads the
animation with the current draft. The shader multiplies the existing reveal
opacity and updates uniforms without recompilation, including while idle.

**Copy cutoff settings** exports versioned JSON with the asset, 3D distance
metric, model-space origin, radius, and feather. The comparison toggle does not
alter the exported choice. A manual-copy field is available if clipboard access
fails. Drafts stay in this browser; the public scene and original file remain
unchanged. The debug page and all its assets require login and are uncached.

### Hero splat color grading

Choose **Color grade the hero splat** in admin to open `/?debugSplatColor`.
This authenticated preview grades the real Fairview renderer with master RGB,
red, green, and blue curves, plus eight selectable choices including no LUT.
The seven creative looks are generated 16³ LUTs, not film-stock emulations or
camera conversion LUTs. LUT strength blends the look before the curves, and
the existing depth transition is preserved. **Show original** bypasses grading.

Drag one of nine fixed input anchors or edit its 0–255 output with the keyboard.
The draft saves only in this browser. **Copy settings** copies versioned JSON
with the target asset, LUT, strength, and all four curves; paste it into chat to
request a permanent grade. The expandable settings field provides a manual-copy
fallback. The public hero currently uses **Warm film at 100%** with neutral curves, selected
from the studio. The shared grading runtime applies the same grade before the
depth transition; the StepNote splat is unchanged.
The studio UI and preview require an admin session and are served uncached.
The grading math and renderer modules are public dependencies of the hero.

After signing in at `/admin/`, choose **Open portfolio debug mode**. This opens
`/?debugPortfolio` with an authenticated, private ASCII preview, regardless of
the public feature switch. It does not enable ASCII for visitors or change their
saved preferences. The debug page and diagnostic assets require a valid admin
session and are served without caching.

The panel records frame gaps over 80 ms, physics/drawing/geometry timing, both
splat renderers, browser long tasks, script attribution where supported, and
heap size where available. Pause workloads or switch cached glyph rendering off
to compare the old text renderer. Clear measurements after startup before each
comparison. Download the JSON report after reproducing a pause; reports stay
local until explicitly downloaded and shared. A blank script attribution does
not identify a specific browser-internal cause. GPU completion is not measured.

Run regression checks with:

```sh
node tests/ascii-physics.test.cjs
node tests/site-settings.test.mjs
node tests/portfolio-debug.test.cjs
node tests/admin-settings.test.cjs
node tests/splat-color.test.mjs
node tests/splat-reveal.test.mjs
node tests/splat-camera-intro.test.mjs
node tests/splat-cutoff.test.mjs
node tests/film-grain.test.mjs
```

### Film grain

The grain is one fixed canvas above the whole page, hero and photos included (`initFilmGrain` in `script.js`, `film-grain-core.mjs`). It is painted once, at the screen's pixel ratio capped at 2, with the same feTurbulence tile as the static `--film-grain` in `styles.css`. The tile is colour grain: grey specks plus softer per-channel colour noise. Each speck's opacity follows the noise's distance from its middle in both directions, so the grain lightens and darkens equally instead of laying a grey haze over the hero (a uniform alpha lifted black by about 20 levels; this lifts it by about 5). It shimmers by jumping its transform between 16 offsets inside one tile from a 10fps interval, so each tick is a composite with no layout or repaint and the page idles between ticks. The interval stops while the tab is hidden, under reduced motion and with data saver on, leaving still grain. It sits at z-index 10015, above every `backdrop-filter` panel, so no blur ever resamples moving grain. Until the canvas is painted, and without JS, the static tile on `body` and the cards stands in; `html.grain-live` swaps them. `GRAIN_FPS` and `GRAIN_PIXEL_RATIO` are the cost knobs. `tests/film-grain.test.mjs` checks the canvas tile still matches the static tiles.

### Private distance fog preview

After signing in at `/admin/`, open **Tune foreground & background fog** (`/?debugSplatFog`). Adjust start distance, falloff distance, background darkening, background blur, fogginess, and fog color in real time. Distance is measured in 3D model units from the body; full effect is reached at start + falloff. Blur adds screen-space Gaussian variance with opacity compensation, approximating lens blur without a second scene render.

The hero now uses the approved 10-unit cutoff with zero feather on desktop and mobile. Fog preview keeps that cutoff active. **Compare without fog** bypasses only fog. **Copy fog settings** exports JSON including the baseline cutoff. Drafts persist locally and Replay intro keeps them; this studio does not save fog to public settings.

Run `node tests/splat-fog.test.mjs` to verify distance falloff, shader composition, blur compensation, and mobile uniform updates.

The public hero now also uses the approved black distance fog: start 1.1, falloff 2.2, darkening 0.47, blur 4.2 px, fogginess 0.52. The shared renderer applies this on desktop and mobile before shader warmup. Studio drafts and comparisons remain private.

Fog remains active throughout scrolling. The existing theme-aware CSS edge gradient overlays the fogged splat; scrolling never bypasses the chosen fog or blur. This uses the existing single scene render.

### Private edge / scroll gradient preview

In admin, open **Tune edge / scroll gradients** (`/?debugSplatOverlay`). Dark and light each have independent strength (0–100×) and scroll start (0–97% of the hero cycle). Strength increases gradient stop opacity rather than relying on CSS opacity above 1. The gradient finishes fading in at 98%. Switch preview theme, scroll normally or use the scroll-position slider, compare original overlays, and copy both themes as JSON. Drafts persist only in the browser; public overlays are unchanged. Fog stays active under the overlay.

Run `node tests/splat-overlay.test.mjs` and `node tests/site-settings.test.mjs`.

The same private viewer includes **Light theme backdrop** start/end sliders and a final color picker (white by default). The backdrop interpolates from #111111 with smooth easing, affects only light theme, and is included in version 2 copied settings. Existing version 1 theme drafts migrate without losing strength or timing.

The public hero now uses the selected overlay settings: dark strength 2.4×, light strength 21×, both starting at 0% scroll. In light theme, the backdrop blends from #111111 to #ffffff across the full 0–100% hero scroll cycle. Fog stays active. The admin studio resets to these public values and still keeps edits local.

Vignette strength applies only to the radial edge gradient. The full-frame wash was removed so the center stays transparent even at high strengths; selected timing, theme strengths, fog, and light backdrop transition remain unchanged.

The selected full-frame tint is restored. A separate black screen-space vignette sits above the scene, weighted toward the left, top, and bottom with a clearer right side. It uses the intro-overlay fade (scroll 8% to the existing vignette fade end); the theme-colored scroll fade remains independent. Shared pseudo-element positioning/content is restored so both layers render.

### GPU and heat diagnostics

`/?debugPortfolio` now reports actual WebGL draw submissions per second, drawing-buffer size, optional asynchronous GPU timer samples, last worker sort duration, effect uniforms, video decode/drop counters in downloaded reports, and the viewer's actual running state. The UI animation tick is labeled separately from draw frequency. GPU timers use `EXT_disjoint_timer_query_webgl2` when available and never call `gl.finish`; absence of samples does not mean zero GPU work.

Private comparison controls bypass blur, fog, grading, hero overlays, individual splat render/update calls, videos, floating title, and grid glow. They never save production settings. Clear measurements between comparisons, repeat the same movement, and allow several seconds of sampling. Pause recording and close the tab when finished. The debug page forces the ASCII preview on after scrolling into content, even when public ASCII is off, and adds instrumentation overhead; compare against the public page too. A one-load 1× pixel-ratio comparison link is provided. These tools cannot measure macOS temperature, fan speed, total GPU memory, or system energy.

## Project lightbox

Clicking a project or experience preview opens it in the media lightbox (`mediaLightbox` in `script.js`). The text beside the media is cloned from the card. To show a longer overview there instead of the card's short description, add `<template data-lightbox-overview>…</template>` anywhere inside the card; its content replaces `.project-showcase-description`, the `.stepnote-project-copy` paragraph (link buttons are kept) or `.experience-points`. Style it under `.media-lightbox-overview`; see Waypoint in `index.html` for the `.overview-lead` / `.overview-section` / `.overview-heading` structure.

The lightbox shows a "Scroll for more" cue whenever its content overflows. StepNote registers a `kind: "gallery"` source (`STEPNOTE_GALLERY` in `script.js`) with web-sized JPEGs from `assets/StepNote/`; the PNG originals there are not used by the site.
