# Open Development Kit (ODK)

ODK is a modular AI development kit for AI assisted software development. It provides an orchestrator plus focused specialist agents for project readiness,
implementation, OpenSpec workflows, and optional modules.

## What is included

- **ODK orchestrator**: the concise, collaborative user-facing agent and
  delegation coordinator, offering goal-relevant ideas and raising
  evidence-based material concerns while preserving existing workflow
  approvals and specialist boundaries.
- **Readiness specialist**: assesses project guidance and prepares approved
  updates for AI-assisted development.
- **Implementation specialist**: carries out approved software changes.
- **OpenSpec workflows**: explore, propose, apply, and archive project changes.
- **Optional modules**: the release includes a catalog and manifests for
  capabilities such as Wiki; their functional files are installed only in a
  project where they are selected.

ODK core installation and optional-module setup are intentionally separate.
Core installation includes the optional-module catalog and lightweight
manifests, but not optional functional files or module data. Readiness installs
selected functional files in the current project; declining a module does not
remove it from the release catalog or future setup choices.

## Install

Follow [INSTALL.md](INSTALL.md) to install ODK into an existing or new project.
Installation guidance resolves a release from the requested GitHub repository,
preserves existing files, and reports conflicts before writing. Installations
use published GitHub releases only; when no version is specified, the highest
semantic version is selected, including pre-releases. Core is installed
first; optional modules are selected separately.

After core installation, select **ODK** in the VS Code Agent picker. Run
`/odk-readiness-check` to assess the project and choose optional modules to
install in that project.

## Update

Select **ODK** and run `/odk-update` to check for a newer published release.
By default, the highest semantic version is selected, including pre-releases;
you can request a specific newer release instead. Downgrades are not supported.

The update covers core and all installed modules together. It previews additions,
replacements, removals, and configuration changes before asking for approval.
Each locally modified managed file also requires separate approval before it
can be replaced or removed. Declining either approval leaves the installation
unchanged.

Updates preserve project configuration, unrelated files, the installed-module selection, and
module data such as Wiki content. Only the recorded release changes in the
configuration. If an update fails after writes begin, ODK reports the partial
state and any required manual recovery; it does not promise rollback.

Commit-based installations are not automatically migrated. Updates also
require both the installed and target releases to contain the required
inventories and module data-root declarations; older releases without them
cannot be updated by this workflow.

## Documentation

- [Installation guide](INSTALL.md)
- [Module maintenance and contribution guide](CONTRIBUTING.md)
- [OpenSpec project specifications](openspec/specs/)

## Contributing

Repository maintenance guidance is in [CONTRIBUTING.md](CONTRIBUTING.md).
Changes to observable behavior should also update the relevant OpenSpec
specifications.

## License

This project is licensed under the [MIT License](LICENSE).
