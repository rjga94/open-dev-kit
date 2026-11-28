# Tasks

## 1. Base structure and validation

- [x] 1.1 Rename the existing shared agent instructions to `core/agent.core.md` and the Copilot adapter source to `odk-<module>.agent.md`; update the manifest, adapter, and dependent references. Verify source and installed paths resolve, the adapter's installed destination and profile behavior remain unchanged, and the existing installation/update workflow handles the changed shared-instructions path safely.
- [x] 1.2 Extend the module-manifest validator to require the agreed base files, appropriate manifest references, and a hidden but delegatable Copilot profile; add focused tests for valid modules, missing or misnamed files, incorrect references, and visibility or delegation flags. Verify with `python3 -m unittest discover -s tests -p 'test_module_manifest_validator.py'` and `python3 scripts/validate_module_manifests.py`.
- [x] 1.3 Add generic module-authoring guidance to `CONTRIBUTING.md` explaining the required base, expected file content, optional assets, registration, and validation; verify it does not name or link to a specific module example and does not mandate fixed Markdown headings.
