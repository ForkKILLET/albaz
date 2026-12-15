# @albaz/admin-server

Local HTTP bridge between browser-based administration and [admin-core](../admin-core) / [admin-git](../admin-git). No shell commands or arbitrary data-directory access are exposed. The server is independent of the CLI and [admin frontend](../admin-frontend).

## Starting

```ts
import { startAdminServer } from '@albaz/admin-server'

const service = await startAdminServer({ dataDir: './data', port: 1802 })
console.log(service.url, service.token)
// await service.close()
```

The server listens only on IPv4 loopback and uses `http://localhost:1802` as its default origin. Each start creates a random session token by default; the workspace dev watcher supplies its own randomly generated `sessionToken` to keep the same session across automatic restarts. All API requests require `Authorization: Bearer <token>`; the server checks Host and Origin against its `localhost` URL and does not provide cross-origin access. Responses are not cached. Without a frontend the public root URL provides an informational text response; the CLI supplies static or Vite middleware through `createFrontend(server)` to serve the app on the same origin. This is a local, single-user service, not a remote hosting/authentication solution.

Options include `autoCommit` (default false), `commitMessage`, `resolveDeployment(signal?)` (resolve the configured online data endpoint), and `publication: { remote?, branch? }` (enable Git publication with the configured target).

When the CLI enables browser pairing, `GET /api/v1/session` returns a non-secret project/origin scope. A client with the launch token can pair via `POST /api/v1/session` and receive a random, 30-day Bearer credential. `DELETE /api/v1/session` revokes the credential presented by the browser. Only SHA-256 hashes and expiration times are persisted, under `$XDG_STATE_HOME/albaz/admin-sessions` (default `~/.local/state/albaz/admin-sessions`); no cookies or project configuration are used to store credentials. For a lost browser, remove its hashed session record, or clear the session directory to revoke all remembered browsers.

## API v1

All paths below are relative to `/api/v1`. Post IDs are stable manifest IDs, URL-encoded as a single segment. JSON request bodies must use `Content-Type: application/json` and are limited to 4 MiB. Successful responses are the corresponding core/adapter result, without an envelope. The request schemas are exported by `@albaz/schema`; response types can be imported type-only from admin-core and admin-git.

| Method | Path | Request / response |
| --- | --- | --- |
| GET | `/capabilities` | Workspace ID, Git, auto-commit, deployment and publication availability |
| GET | `/snapshot` | `BlogSnapshot`: manifest and revision |
| GET | `/posts/:id` | `PostSnapshot`: metadata, manifest revision and content |
| GET | `/preview/image?path=<data-relative path>` | Binary PNG, JPEG, GIF, WebP or AVIF (at most 20 MiB). Add `&purpose=favicon` for SVG and ICO icons. Requires the same Bearer session; rejects hidden paths and symlinks leaving the data directory. |
| GET | `/validate` | `ValidationReport` |
| GET | `/status` | `ContentStatusReport` |
| PATCH | `/blog` | `AdminUpdateBlog` → mutation result. With `commit: true`, optionally pass the plan's `expectedCommitRevision`. Omit edits to commit saved settings or a replaced favicon. |
| POST | `/posts` | `AdminCreatePost` → mutation result and new ID |
| PATCH | `/posts/:id` | `AdminUpdatePost` → mutation result |
| DELETE | `/posts/:id` | `AdminRemovePost` → removal result (retains content file) |
| POST | `/sync` | `AdminSyncContent` → content sync result; optional `contentRevisions` checks reviewed revisions by post ID |
| POST | `/posts/:id/move/plan` | `AdminPlanMove` → content move plan |
| POST | `/posts/:id/move` | `AdminMoveContent` → content move result |
| GET | `/git/status` | Local Git status |
| GET | `/git/log?limit=30` | `{ commits, nextCursor }`; pass `cursor=<nextCursor>` to get the next page, or omit it to start at HEAD |
| GET | `/git/remote-head` | `RemoteVersionHead` from the configured Git publication target or current branch's upstream; `null` when no upstream is configured. Queries the remote without fetching or pushing. |
| GET | `/git/commit/plan` | `PendingVersionCommit`: saved blog changes, patches, parsed manifest comparison when available, and review revision |
| GET | `/git/workspace/patch?file=<path>` | Read-only diff against HEAD for a data-relative file reported by Git status, including dotfiles. Ignores Git internals and never follows symlinks. Does not change the commit plan. |
| GET | `/git/files` | Editable repository files, existing directories and file draft paths |
| POST | `/git/file/preview?path=…` | Compare `{ text }` against saved ignore rules without writing to the workspace. Returns newly ignored, newly included and matching tracked paths. |
| GET | `/git/file/log?path=…` | First-parent history for a managed file, paginated like `/git/log`. |
| GET | `/git/file/version?path=…&hash=…` | File patch and UTF-8 text at a commit on the current branch. Text is null for deleted or non-regular files. |
| GET, PUT | `/git/file?path=…` | Read or save UTF-8 text for one managed file. PUT requires `{ text, expected }` (disk revision or null for creation). Commit separately with `type=repository` and the returned `commitRevision`. |
| GET, PUT | `/git/file/draft?path=…` | Private text draft. PUT checks the draft revision and accepts `{ expected, value: { text, base } }` or null value to clear it. |
| POST | `/git/commit` | `AdminCommit` → local `VersionCommitResult` |
| GET | `/posts/:id/log?limit=30` | `{ id, commits, nextCursor }`; pass `cursor=<nextCursor>` to get older changes to this article |
| GET | `/deployment?verify=true` | Deployment comparison; verify defaults to false. Git history may add a `direction` to changed posts. |
| GET, PATCH | `/settings` | Read the selected project config when the CLI provides an editor, or update its `data`, `git` and `deployment` sections. PATCH replaces supplied sections and requires the last read revision. |
| GET | `/git/commit/changes?hash=<hash>` | List article, blog, and other file changes against the first parent (empty tree for root commits). The manifest is listed separately. Add `file=<repo-relative path>` for an individual Git patch. |
| GET, POST | `/git/commit/reword?hash=<hash>` | Preview a local message rewrite. POST the reviewed `branch` and `head`, with an optional full `message`. Without `message`, use the suggested message, including the existing body. Returns the new hashes and a local backup ref. |
| GET | `/publish/deployment?revision=<commit>` | Check live data against the exact Git commit, without pushing. Add `wait=true` to wait up to 60 seconds for it to go live. |
| GET | `/publish/pending-count` | Count articles added, removed, or changed between the configured Git target and local HEAD without fetching or checking the live site; `count: null` if the comparison cannot be established locally. |
| GET | `/posts/:id/diff` | Local/online post snapshots and metadata differences |
| GET | `/posts/:id/dependencies/deployment` | Compare the saved post's declared dependencies with the configured live data endpoint, independently of the online manifest. Returns checked paths and any missing, changed, or unverifiable files. |
| GET | `/posts/:id/diff?ref=HEAD~1` | Local/historical post snapshots and resolved Git ref |
| POST | `/publish/plan` | No body; validated Git plan, warnings and deployment status |
| POST | `/publish` | `AdminPublish` → Git push result, plan and warnings. Deployment is checked separately. |

### Mutations

The client retains revisions from its reads. For example, after obtaining a post snapshot:

```json
{
  "expected": {
    "manifestRevision": "<snapshot.manifestRevision>",
    "contentRevision": "<snapshot.content.revision>"
  },
  "patch": {
    "title": "New title",
    "content": { "text": "# Edited article" }
  }
}
```

Send this to `PATCH /posts/:id`. Metadata-only changes do not require the content revision. Creation, removal, blog edits and sync use `expectedManifestRevision`. Sync optionally accepts an array of stable IDs. To execute a move, send the plan's `destinationPath`, `manifestRevision`, and `contentRevisions` to the move endpoint; the server recalculates all actual writes.

Mutations support optional `commit: boolean` and `message: string` to override the configured auto-commit behavior. An explicit message enables committing unless `commit: false` is set. A successful commit appears in the mutation result as `gitCommit`.

Settings commits through `/blog` or `type=blog` include only the manifest's `blog` object and the current data-relative favicon. Other staged and unstaged edits, including article changes in the same manifest, are preserved. Missing or ignored icons can be saved locally with `commit: false`. Site-root paths and HTTP(S) URLs are references only; replacing an icon never deletes the old one.

Use `GET /git/commit/plan` and `POST /git/commit` with a scope in the query string. POST requires `expectedRevision` and accepts a custom `message`. The server rechecks the scope and file versions before committing. No commit pushes to a remote.

Fully staged files commit normally. For each `staging.state: "partial"` in the selected scope, send exactly one entry in `versions`: `{ path, version: "staged" | "worktree" }`. The former keeps later edits on disk; the latter commits the disk version. Workspace plans provide staged and unstaged patches in addition to the combined patch. For a blog settings commit, use `@albaz/index.json` for the settings choice and the icon path for the favicon choice.

- `type=all` (default): review all managed files, including the current local icon and Git-visible `.gitignore` files throughout the data directory. Staged managed files block this operation.
- `type=repository&path=…` (POST): commit one adapter-managed repository file using its `files[].revision` from the workspace plan. This does not include settings, articles or unrelated staged changes.
- `type=workspace-file&path=…` (POST): commit one partially staged managed file using the workspace plan revision and one version choice. Excluded paths are not eligible.
- `type=blog`: review saved settings and the favicon. GET accepts a proposed `favicon` (empty to clear); use the plan revision for `PATCH /blog` when saving edits.
- `type=post&id=…`: review one saved post, its body and exclusive dependencies. Metadata commits isolate the post by ID, preserving unrelated staged and unstaged fields. Shared assets appear in `assets` but not in `files`.
- `type=asset&post=…&path=…` (POST): commit one dependency declared by that saved post using its entry's `assets[].revision`. Omit `post` for the reviewed favicon and use the blog plan revision. No settings or drafts are saved.

### Publication

First request a plan. Only when the user confirms it, send the plan's `target`, `revision`, `remoteRevision`, `sourceBranch`, and `settingsRevision` (when returned) in the `expected` object of the publication request. If the prepared plan no longer matches, the server refuses to push. Optional `wait: true` waits for online deployment (timeout in seconds, default 60, maximum 300). Push success and deployment confirmation are separate; an online timeout does not undo publication.

### Errors

Errors follow `{ error: { code, message, details? } }`. Request errors use 400 (or 413/415); missing authentication 401; disallowed origin 403; missing post or route 404; revision conflicts and Git preconditions 409; domain validation failures 422; unavailable online endpoint discovery 502. Unexpected or persistence failures use 500. A `git_commit_failed` response includes the successfully saved mutation in `details.result` and affected paths in `details.paths`. Clients should refresh after a conflict or partial failure, never silently overwrite using a new revision.
