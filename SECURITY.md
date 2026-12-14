# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for a security problem. Use GitHub's private reporting instead: on the
repository page choose **Security**, then **Report a vulnerability**. Include the steps to reproduce, the browser and
version, and what an attacker could do. We will reply as soon as we can, aim to fix real problems quickly, and credit
you if you want.

## What Screeno does and does not do

- Everything stays on your computer. Recordings are written to a private browser storage area, then saved to your
  Downloads folder. Nothing is uploaded and no data is sent anywhere.
- No analytics, no remote code, no network requests from any page of the extension.
- Permissions are the minimum it needs: tabCapture, offscreen, activeTab, scripting, storage, unlimitedStorage and
  downloads. It has no access to website content, history or cookies.
- The panel and the round camera are shown on the page in extension frames that are reachable only through a
  per-session address, so a website cannot embed them.

## Supported versions

Only the latest release is supported.
