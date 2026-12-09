# Design tooling

The design pass on the website and app UI used the following local agent skills. They are installed
in this working copy, not vendored into the repository. Reinstall a skill with
`npx -y skills add <owner>/<repo> --skill <name> --yes`; Impeccable installs with its own CLI
(`npx -y impeccable install --providers=opencode --scope=project`).

## Installed and verified

Verified means the skill directory contains a readable `SKILL.md` and its reference/script files.
Directories are relative to the repository root.

| Resource | Source | Location | Verified |
| --- | --- | --- | --- |
| Impeccable | `impeccable` CLI | `.opencode/skills/impeccable` | 63 files, `SKILL.md` |
| Hallmark | `nutlope/hallmark` | `.agents/skills/hallmark` | 2 files, `SKILL.md` |
| Taste Skill | `Leonxlnx/taste-skill` | `.agents/skills/design-taste-frontend` | 91 files, `SKILL.md` |
| Awwwards | `juliobsz/skills` | `.agents/skills/awwwards` | 23 files, `SKILL.md` |
| Jury | `juliobsz/skills` | `.agents/skills/jury` | 7 files, `SKILL.md` |
| Animate | `cth9191/animate` | `.agents/skills/animate` | 28 files, `SKILL.md` |
| Blueprint | `Nyxera0x/blueprint` | `.agents/skills/blueprint` | 5 files, `SKILL.md` |
| Clone Site | `cth9191/site-clone` | `.agents/skills/clone-site` | 10 files, `SKILL.md` |
| DOM Clone | `cth9191/site-clone` | `.agents/skills/dom-clone` | 3 files, `SKILL.md` |
| Remix Site | `cth9191/site-clone` | `.agents/skills/remix-site` | 8 files, `SKILL.md` |
| Shader Extract | `cth9191/site-clone` | `.agents/skills/shader-extract` | 25 files, `SKILL.md` |
| Oil Motion | `oil-oil/oil-motion` | `.agents/skills/oil-motion` | 6 files, `SKILL.md` |
| Brag | `hyperframes` bundle | `.opencode/skills/brag` | 430 files, `SKILL.md` |

Taste Skill's repository folder is `skills/taste-skill`, but the skill's declared name is
`design-taste-frontend`. Installing it with `--skill taste-skill` fails; use
`--skill design-taste-frontend`.

## Unavailable, not installed

| Resource | Reason |
| --- | --- |
| `cth9191/blender-to-web` | Repository README returns 404; no verifiable install source. |
| `awesome-design-md` | Reference collection of design-system documents, not an installable skill. |

The 3D stack (Blender-to-Web, AnyMachine, Blueprint) was reviewed and left out of the website work:
there is no 3D subject on the page that would earn the cost or the download. Blueprint is installed
and available if a future task needs it.

## How the tooling was used

- `npx impeccable detect website/` scanned the static page and CSS for anti-patterns (eyebrows,
  low-contrast text, cramped borders, overused fonts, cream palettes). All reported findings were
  fixed; the final static scan is clean.
- Taste Skill's `copy-lint.mjs` was run on `website/index.html`: 0 FAIL, 0 WARN.
- Taste Skill's `consistency.mjs` was run at 1440, 1024, 820, 768, 390 and 320. Its structural
  checks (one section per viewport, its own `.wrap`/`nav`/`closing` class system, its section
  borders and full-screen rhythm) describe the kit's page model and were not applied wholesale; the
  accessibility, tap-target, copy and focus findings it raised were fixed. This is recorded here so
  the remaining structural differences are explicit, not silently ignored.
- Axe-core (WCAG 2.1 A/AA) was run in headless Chrome at 1440 and 390: 0 violations. Layout shift
  is 0, no horizontal overflow at 320, 390, 768, 1024 or 1440.
