# Vaultite plugins

Plugins that live outside the app's repo, written against the public plugin API only: the same rules as any vault
plugin (`vau docs vault-plugins`, the app's `plugins/CLAUDE.md`). The app's checkout is `../vaultite` (`$VAULTITE_APP`).

- One folder per plugin, its id as the name, `manifest.json` at its top with `repo: "Vaultite/plugins"`.
- `bundles/<id>/`: community bundles (the app's `core/docs/bundles.md`), listed in `directory/listed.json`'s `bundles`
  (`Vaultite/plugins/bundles/<id>`). Each states every key the app's own bundles set (the look, the editor, the new
  tab, plugin settings: so it replaces their setup) but never the user's own look (theme, colours, fonts: the app's
  `core/look.ts` PERSONAL_LOOK), says its `kind` (Life OS and Agents: `pack`); a restyle, only appearance.json and its
  themes and snippets, names just the keys it changes (a look). Each installs only this repository's plugins, and passes
  `node test_bundles.ts` (run by test.ts).
- Types against the app: `ln -s ../vaultite/node_modules node_modules` once, then `npm run typecheck`.
- Check one: `node ../vaultite/tools/check_plugins.ts --plugin <id> --installable`. A release is a tag
  `<id>/v<version>` matching its manifest's `version`.
- A pushed release tag rebuilds the directory (`index.yml`, also daily). After changing a bundle (and pushing),
  rebuild it by hand, or Browse won't show it until the daily run:
  `GITHUB_TOKEN=$(gh auth token) node ../vaultite/tools/plugin-index.ts --listed directory/listed.json --blocked
  directory/blocked.json --out directory/index.json`, commit and push.
- Every plugin here shows in the app's Get plugins (and every bundle in its Browse): public ones only. One person's
  plugins (their tools, accounts, data) go in a repository of their own.
- Tests: `node test.ts [id...]` checks each plugin and runs its `<id>/.test/test.ts` (hidden: never installed, not part
  of its version) on a throwaway server (`testkit.ts`: a sandbox vault, ports 8930-8939, the plugin installed and on).
  QA scripts, `<id>/.test/qa/<name>.mjs <base url>`, use the app's `web/qa/lib` (`qa.mjs` here) and install the
  plugin themselves: only against a throwaway server. `inProcess` (testkit) runs the app in the test's own process, for
  what only its objects show (a plugin's services, an op asked as someone else).
- Try one in a throwaway server, never the user's vault (the app's CLAUDE.md, Running and verifying).
- Comments at most 2 lines; docs short. No one's personal data: made-up names (Alice Park, Lighthouse).

## Plugins
- **Org Mode**: its parser matches Emacs node for node: `node org/.test/conform.ts` (Emacs's trees cached in
  `org/.test/expected/`, redone where `emacs` is installed). Clean room: from the spec and Emacs's output, never Org's
  Lisp source or tests.
- **Git**: runs the user's git in the vault's folder (`git.ts`: argv, its own session, prompts off; ops are the API,
  the panel uses them too). Tests and QA use throwaway repositories (a bare one in a temp folder as the remote) with
  `GIT_CONFIG_GLOBAL` pointing at a made-up author, never the machine's config or GitHub.
- **Coding agents** build on the app's agents API (`@vaultite/core/agents.ts`). Their tests read made-up homes
  (`<id>/.test/fixtures`, pointed at by env vars), never this machine's; `node test_agents.ts` runs some in real
  terminals with fake agents (`VAULTITE_AGENT_LIVE=1`: the real ones, a few cents), on the app's
  `tools/test/agentkit.ts`.
