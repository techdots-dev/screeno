# Releasing a new version

New versions are listed on the repository's **Releases** page (right side of the repo page, "Releases"), each with a
plain-English description and the zip to download.

1. Change `version` in `package.json` (for example `0.2.0`). Also keep `CHANGELOG`-style notes short and in plain words.
2. Write `release-notes/v0.2.0.md`: what is new or fixed, in plain English for someone who just wants to use it. Copy
   `release-notes/v0.1.0.md` as a starting point. The install steps are added automatically from
   `release-notes/INSTALL.md`.
3. Commit and push to `main`.
4. Tag and push the tag:

   ```sh
   git tag v0.2.0
   git push origin v0.2.0
   ```

5. GitHub Actions (`.github/workflows/release.yml`) builds the extension and publishes the release with
   `screeno-chrome.zip` attached. It stops with a clear error if the tag does not match `package.json` or the notes
   file is missing.

Without Actions you can publish by hand: run `npm run zip`, then on GitHub choose Releases, Draft a new release,
pick the tag, paste the notes and `release-notes/INSTALL.md`, and attach the zip as `screeno-chrome.zip`.
