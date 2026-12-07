## What changed

<!-- Summarise the change and link the related issue, for example: Fixes #123. -->

## Why

<!-- Explain the user-visible problem or motivation. -->

## How it was tested

<!-- List the checks you ran and any manual scenarios, including Windows version and two-PC testing
when networking behaviour changed. -->

- [ ] `npm run lint`
- [ ] `npx tsc -b`
- [ ] `npm run build`
- [ ] `cargo fmt --all -- --check`
- [ ] `cargo clippy --all-targets -- -D warnings`
- [ ] `cargo test`

## Screenshots

<!-- Add before/after screenshots for UI changes. Remove personal paths, keys, and private data. -->

## Checklist

- [ ] The change is focused and follows the existing code style.
- [ ] Tests and documentation were updated where needed.
- [ ] No secrets, user data, signing keys, or generated binaries are committed.
- [ ] The change preserves SeekPlay's local-first behaviour (no mandatory cloud account or telemetry).
