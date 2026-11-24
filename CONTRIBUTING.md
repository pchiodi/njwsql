# Contributing to NJWsql

Thanks for your interest! Bug reports, ideas and pull requests are welcome.

## Before you start

- **Bugs**: open an issue with a minimal example (tables, query, expected and actual result).
  The bug report template asks for exactly this.
- **New features**: open an issue first, so we can agree on the design before you write the code.
- **Security problems**: do not open a public issue, see [SECURITY.md](SECURITY.md).

## Contributor License Agreement

Before your first pull request can be merged you need to accept the
[Contributor License Agreement](CLA.md). The CLA Assistant check on the pull request asks you to do it
with one click, once for all your contributions.

The CLA lets the maintainer distribute your contribution under the project license (MPL-2.0) and under
other licenses in the future. You keep the copyright of your code.

## Development

Requirements: Node 18 or later.

```sh
npm install
npm run build    # src/ → dist/ (WebAssembly module + JavaScript wrapper)
npm test         # all the tests, on dist/
npm run serve    # examples on http://127.0.0.1:8000/examples/
```

- The engine is in `src/assembly/` (AssemblyScript), the public API in `src/njwsql.js`.
- `dist/` is committed: run `npm run build` and commit `dist/` together with your changes to `src/`.
  The CI checks that `dist/` matches the sources.
- How the engine works: [docs/internals.md](docs/internals.md).

## Pull requests

- One topic per pull request, with a short description of what changes and why.
- Add or update the tests in `test/cases.mjs`:
  - a new error code (`JS-0040xx`) needs a case in `ERRORS` and its text in `_cfg.lang.error`
    (`npm test` fails otherwise);
  - a new debug phase needs its entry in `_cfg.lang.performance` (checked by `npm test` too);
  - if a change of results is intended, regenerate `test/expected.json` with `node test/run.mjs --update`
    and explain the change in the pull request.
- `npm test` must pass.
- Pull requests are merged with "squash and merge": the pull request title becomes the commit message.

## Code style

Follow the style of the existing code:

- tabs for indentation;
- methods on the prototype (`njwsqlService.prototype.name = function(){ ... }`), configuration and texts in
  `this._cfg` (`_cfg.lang` for messages and labels), object keys in quotes;
- arrow functions when `this` is needed inside a callback;
- comments in English, with the `/////` separators used in the files;
- every source file starts with the MPL-2.0 notice.

## License

By contributing you agree that your contributions are licensed under the [Mozilla Public License 2.0](LICENSE),
as described in the [CLA](CLA.md).
