# Proposal

## Why

The contributor guide explains module conventions but does not define a consistent base structure for new modules. Explicit guidance and automated checks will make required assets predictable without forcing modules to add unused files.

## What Changes

- Document a generic required base consisting of `manifest.json`, `install.md`, `core/agent.core.md`, and `adapters/github-copilot/odk-<module>.agent.md`; other workflows, standards, skills, and adapters are added as needed.
- Describe the expected content of each required file without requiring fixed headings or identifying a specific module as the example: the manifest identifies the module, runtime data roots, file mappings, and adapter references; the install guide covers prerequisites, setup questions or explicitly none, and verification; the shared agent instructions explain responsibilities, boundaries, and reporting to ODK; the adapter includes a description, hidden/delegatable settings, and a reference to the shared instructions.
- Validate the required structure, manifest references, and the Copilot profile's hidden, delegatable settings; cover acceptance and failures with focused tests.
- Rename the existing module's shared agent instructions and adapter source to the new conventions and update their references. Preserve the adapter's installed destination; account for the changed installed path of the shared instructions in existing installations.

## Capabilities

No capability requirements change; this change updates contributor guidance, repository validation tooling, and source organization without changing the module's intended behavior.

## Impact

- `CONTRIBUTING.md`, module source and manifest, and module-manifest validator and tests.
