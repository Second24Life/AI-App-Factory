# Templates

Starter project templates that the generator copies into an output directory and fills in by
plain string substitution. Each template is a self-contained npm project (not part of the root
workspace) and is excluded from the factory's root lint/typecheck.

## Template IDs

| ID           | Directory               | Stack                                        | Scripts                                          |
| ------------ | ----------------------- | -------------------------------------------- | ------------------------------------------------ |
| `node-api`   | `templates/node-api/`   | Node.js 22.18+, TypeScript, `node:http`      | `dev`, `typecheck`, `test`, `build`, `start`     |
| `vite-react` | `templates/vite-react/` | React 19, Vite 8, TypeScript                 | `dev`, `typecheck`, `build`, `start` (preview)   |

Each template contains a `template.json` manifest:

```json
{
  "id": "node-api",
  "description": "…",
  "placeholders": ["appName", "appTitle", "appDescription"],
  "commands": { "install": "npm install", "typecheck": "npm run typecheck", "build": "npm run build" }
}
```

`template.json` is metadata for the factory and should **not** be copied into the generated project.

## Placeholders

Placeholders use the form `{{name}}` and may appear in any text file (including `package.json`,
`index.html`, `README.md`, and string literals in source files).

| Placeholder          | Required | Format / rules                                                        | Example                  |
| -------------------- | -------- | --------------------------------------------------------------------- | ------------------------ |
| `{{appName}}`        | yes      | Valid npm package name: lowercase, `a-z0-9-`, starts with a letter    | `todo-api`               |
| `{{appTitle}}`       | yes      | Human-readable title, single line                                     | `Todo API`               |
| `{{appDescription}}` | yes      | One-sentence description, single line                                 | `A tiny todo list API`   |

Suggested mapping from the normalized `AppSpec` (`@aaf/core`): `appName` ← `spec.slug`,
`appTitle` ← `spec.name`, `appDescription` ← `spec.description`.

Substitution rules for the generator:

- Replace **every** occurrence of each placeholder in every copied text file.
- Values are inserted verbatim into JSON strings, HTML, and TS/TSX string literals, so the
  generator must escape or reject values containing `"`, `'`, `\`, `<`, `>`, `{`, `}` or newlines.
- After substitution no `{{…}}` tokens should remain.
- Copy dotfiles (e.g. `.gitignore`) as-is.

Source files keep placeholders inside string literals, so an unsubstituted template still
typechecks; only `npm install` requires `{{appName}}` to be replaced with a valid package name.

## Entity codegen overlay (factory)

`@aaf/generator` copies a template, substitutes placeholders, then **adds** plan-driven
files (models, repos/routes or React pages, optional auth/API client). The committed
starters stay minimal; entity code is not checked into `templates/` itself.

Capability features without an entity (`search`, `file-upload`, …) are listed as TODOs in
the generated README / `plan-manifest.json` instead of inventing domain nouns.

## Verifying a template in isolation

Copy a template outside the repo, substitute placeholders, then:

```bash
npm install
npm run typecheck
npm run build
npm test        # node-api only
```

Both templates were verified this way on Node.js 24 (Windows).
