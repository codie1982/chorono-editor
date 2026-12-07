# Desktop Home content

`GET /api/editor/home` is served by the packaged editor's authenticated local
Next host. It merges three published sources and returns plain display data.

- Versions shows active stable and beta records for the executable's target
  from Chorono Server's `/api/v1/editor/updates/{channel}/{target}`, plus the
  published tag history from the Chorono Editor GitHub repository.
- News links to the Editor release notes published in Chorono Web's
  `sitemap-docs-resources.xml`.
- Blog shows the first four published articles from Chorono Web's `/blog` index.

The introductory artwork and copy are temporarily hidden. New Project and
Check for Updates are available directly below the Chorono Editor heading.
The header shows the official social profiles with their platform icons.

The manual update action checks the platform's stable CMS feed. HTTP 204 means
the CMS has no published stable package for that target. Past GitHub releases
provide editorial history. The Home feed exposes neither installer URLs nor
an installation command. The update path that downloads and verifies packages
remains a separate feature.

The local host coalesces requests and keeps results for 15 minutes. A manual
refresh has a 30-second upstream cooldown. Each remote read has a five-second
timeout and a 512 KiB decoded-body budget. Sections can fail independently and
local project navigation remains available offline.

For example, after publishing a signed mac-arm64 stable release in CMS, open
Home and choose **Check for Updates**. The version appears once the public
endpoint returns the manifest. Official article and social links use the
existing Electron system-browser handler. Home metadata is unrelated to
project files, SceneAPI, MCP, Player and export formats.
