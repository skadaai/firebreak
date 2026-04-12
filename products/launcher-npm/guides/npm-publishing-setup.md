# NPM Publishing Setup

This guide covers the manual setup required for the `launcher-npm-publish.yml` workflow.

## Required secrets

1. Create an npm access token for the `firebreak` package publisher account.
2. In GitHub repository settings, add the token as the `NPM_TOKEN` actions secret.

## Versioning rule

1. Update `products/launcher-npm/package.json` before merging the next publishable launcher change.
2. The workflow only publishes when the version in `package.json` is not already present on npm.

## Publish flow

1. Merge a change to `main` that touches the npm launcher product or one of its tracked runner-owned symlink targets.
2. GitHub Actions stages `products/launcher-npm` into a temporary directory with `cp -LR`.
3. The staged copy is published with `npm publish --access public`.
