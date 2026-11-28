# Jalol Satimov | Portfolio

The source for my personal website, [jalolsatimov.com](https://jalolsatimov.com). It covers my software engineering experience, some projects I've built, and how to get in touch.

I study Computational Mathematics and Statistics at the University of Waterloo, and I'm open to Winter 2027 internships.

## What's on the site

- A 3D Gaussian splat as the opening scene, which reveals itself on load and changes as you scroll
- My experience at WATonomous (autonomy software) and TradExim (full-stack)
- Projects, including [StepNote](https://stepnote.jalolsatimov.com/), [Behaviourly](https://devpost.com/software/behaviourly) and [Job Crawler](https://jobdashboard.jalolsatimov.com/)
- Light and dark themes, with layouts for both desktop and mobile
- A private admin page for updating my résumé and adjusting some of the visual effects

## Built with

The front end is plain HTML, CSS and JavaScript, with no framework or build step. The 3D scenes are rendered with [GaussianSplats3D](https://github.com/mkkellogg/GaussianSplats3D) and Three.js, using custom shader changes for the reveal, color grading and fog.

It's hosted on Cloudflare Pages. Pages Functions handle the admin and résumé routes, and R2 stores the uploaded résumé and site settings.

## Running it locally

For the public site, any static file server will do. From the project folder:

```sh
python3 -m http.server 8787
```

Then open http://localhost:8787. You'll need an internet connection, since some libraries and fonts load from a CDN.

A static server doesn't run Cloudflare Functions, so the admin page won't work this way. To run those too, use Wrangler:

```sh
npx wrangler pages dev . --r2 RESUMES
```

Signing in to the admin page also requires `ADMIN_PASSWORD` and `ADMIN_SESSION_SECRET`. For local use, put them in a `.dev.vars` file and keep it out of version control.

## Tests

The tests run directly with Node, one file at a time. To run all of them and stop at the first failure:

```sh
for test in tests/*; do node "$test" || break; done
```

## Project layout

| Path | Contents |
| --- | --- |
| `index.html`, `styles.css`, `script.js` | The main page |
| `splat-*` | Rendering effects for the 3D scene and the tools used to tune them |
| `ascii-physics.*` | The optional floating ASCII effect |
| `admin/` | The admin page |
| `functions/` | Cloudflare Pages Functions |
| `assets/`, `splats/`, `resume/` | Media, 3D scenes and the résumé |
| `tests/` | Tests |
| `docs/` | Technical notes |

## More detail

[Development notes](docs/development.md) explain how the effects and admin controls work, along with the debugging tools. There are also separate [notes on ASCII performance](docs/ascii-performance.md).

## Contact

- Email: [jsatimov@uwaterloo.ca](mailto:jsatimov@uwaterloo.ca)
- LinkedIn: [jalolsatimov](https://www.linkedin.com/in/jalolsatimov/)
- GitHub: [JaloliddinSat](https://github.com/JaloliddinSat)
