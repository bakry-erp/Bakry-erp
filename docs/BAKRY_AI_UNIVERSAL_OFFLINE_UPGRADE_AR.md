# Bakry AI Universal Offline Upgrade

## Goal
Deliver one integrated Bakry AI upgrade for Bakry ERP V9.4.17 R6.1. The application remains fully offline at runtime. The existing EXE build and installer architecture must not be replaced.

## Non-negotiable constraints
- Preserve ERP release identity: V9.4.17 R6.1.
- Preserve the existing Windows EXE/PyInstaller/Uvicorn/WebView build pipeline.
- No runtime network calls, telemetry, cloud inference, external API, Ollama, or post-install model/runtime downloads.
- Bundle the approved GGUF model, target-specific llama.cpp runtime, licenses, manifests, and page knowledge in the installer.
- Keep the operational SQLite database authoritative and read-only to the assistant. Never let model output write financial records.
- Respect the active user's permissions before retrieving records, opening pages, or invoking actions.
- Require explicit confirmation for destructive, financial, or backup/restore actions.
- Never expose internal table names, file paths, source names, or implementation details in user-facing chat.

## Repository baseline audit (2026-12-27)
The main branch already contains an initial offline AI foundation:
- `desktop/backend/local_ai.py`: local llama.cpp/GGUF discovery, device detection, model/runtime selection, inference, and answer sanitization.
- `desktop/backend/ai_memory.py`: isolated local conversation memory database with optional FTS5.
- `js/modules/bakry-ai.js`: chat UI, local summary/lookup helpers, and desktop bridge calls.
- `desktop/resources/ai/knowledge/BAKRY_ERP_GUIDE_AR.md`: a short user-facing functional guide.
- `desktop/resources/ai/BUNDLE_MANIFEST.json`: model/runtime packaging intent and compatibility metadata.
- Existing HF32/HF40 tests cover adaptive selection, model metadata, runtime packaging, and selected offline inference checks.
- The post-PR-72 main build completed all four Windows x86/x64 package jobs and their embedded AI smoke checks. This is CI evidence, not proof of physical-device compatibility or a published Release.

This foundation is not proof that every page, every operational dataset, every action, or every installer target is complete. The current guide is high-level and must be expanded from the actual application routes, permission rules, and page implementations. The current UI also contains keyword-based local fallback answers; these must not be mistaken for comprehensive natural-language understanding.

## Work package A — Full application knowledge
1. Enumerate every registered route/page, sidebar item, modal/workflow, and page action from the actual application source.
2. For each page document: purpose, visible fields, filters, actions, dependencies, permissions, validations, and safe navigation identifier.
3. Build a machine-readable page/action catalog and a concise Egyptian-Arabic knowledge guide from that catalog.
4. Add coverage tests that fail when a registered page or permitted action is missing from the catalog.
5. Keep the catalog synchronized with code changes; do not rely on a manually maintained generic page list alone.

## Work package B — Live local data grounding
1. Inventory all operational SQLite domains and all supported JSON import/export formats from the actual code.
2. Provide permission-filtered, read-only query services for customers, guarantors, contracts, installments, collections, promises, sales, purchases, inventory, treasury, reports, branches, and audit data where those domains exist.
3. Use parameterized queries, bounded result sizes, explicit date/branch filters, and deterministic aggregation.
4. Treat imported JSON as source/import material only; validate and normalize it through the application's existing import pipeline. Do not silently treat arbitrary JSON files as live operational truth.
5. Build a local search index only where useful. SQLite remains the source of truth for balances and counts.
6. Ensure new/updated/deleted/imported data is visible immediately by querying live data or by transactionally updating/invalidation of derived indexes.
7. Do not copy all customer PII into prompts. Retrieve the minimum authorized records required for each question.

## Work package C — Intent, conversation, and answer quality
1. Classify requests as small talk, general question, page help, entity lookup, report/query, navigation, or action.
2. Preserve multi-turn context with bounded local conversation memory.
3. Normalize common Egyptian Arabic spelling variants, numerals, names, and short follow-up questions.
4. Ground every numeric/financial claim in a structured local result; reject or clearly qualify unsupported numbers.
5. Add relevance checks so unrelated or malformed model output is discarded and retried once with a constrained prompt, then replaced by a concise clarification.
6. Prevent instruction leakage, prompt injection from stored text, source/path/table disclosure, and accidental exposure of sensitive fields.
7. Keep casual responses natural without allowing small-talk heuristics to override explicit user intent.

## Work package D — Safe command execution
Implement a strict allowlisted action registry. Initial user-facing intents:
- "افتح العملاء" -> navigate to the customer page.
- "هات ملف العميل أحمد" -> permission-filtered customer search; disambiguate multiple matches before opening.
- "اعرض الأقساط المتأخرة" -> run the authoritative overdue query and show results.
- "اعملي تقرير تحصيل الشهر" -> build the monthly report using an explicit date range and existing report logic.
- "روح للخزينة" -> navigate only if the role is allowed.
- "دور على فاتورة العميل" -> ask for the customer/invoice identifier if missing; search using existing invoice lookup.
- "اعمل نسخة احتياطية" -> show backup scope and request confirmation before invoking the existing backup service.

Navigation is non-mutating. Read actions must use the existing permission checks. Mutations, financial actions, deletion, restore, and backup must use existing application services and explicit confirmation. Never execute arbitrary model-generated code, SQL, shell commands, or direct database writes.

## Work package E — Adaptive offline engine (highest current priority)
1. Keep the engine and approved GGUF language model bundled together in the existing installer; no separate user installation, runtime network, or post-install download.
2. Retain the current statically linked llama.cpp runtime and pinned Egyptian-Arabic GGUF model unless measured comparisons prove a smaller, faster, equally capable alternative.
3. Keep the runtime binary below the existing 100 MB ceiling and the approved default model within its verified package-size ceiling; report engine size and model size separately.
4. Select a runtime by OS generation, process architecture, CPU instruction support, available RAM, and tested compatibility—not merely OS labels.
5. Validate model/runtime compatibility, GGUF integrity, chat-template behavior, Arabic tokenization, output decoding, and end-to-end inference for every package target.
6. Configurable CPU thread caps, context limits, and generation limits are present; active-process cancellation is now being added and must be validated on Windows x86/x64 before acceptance.
7. Keep the ERP responsive while inference runs; cancellation must terminate the child process, return control promptly, and clear process handles after completion.
8. Verify packaged runtime/model/license hashes and prove that no network access is attempted at runtime.
9. Distinguish unsupported hardware from supported-but-slow hardware and provide a safe rules/query-only fallback without disabling the ERP.
10. Do not reduce model quality or replace the Egyptian fine-tuned model solely to reduce installer size; compare quality, dialect, latency, RAM, and package size before approval.

## Work package F — Windows matrix and release
Required package targets:
- Windows 7 x86
- Windows 7 x64
- Windows 10/11 x86
- Windows 10/11 x64

The runtime selection matrix must also be regression-tested for Windows 8 and 8.1 x86/x64. These tests verify OS detection and legacy-runtime routing only; they do not establish physical compatibility. Windows 8/8.1 remain unverified until real-device or dedicated-runner tests pass. CI smoke tests are necessary but do not replace physical-device testing. Verify installation, first launch, model discovery, offline inference, page navigation, SQLite read-only queries, cancellation, uninstall/upgrade behavior, and ERP operation with AI unavailable. Do not claim Windows 7 compatibility until tested on a real Windows 7 SP1 machine.

## Acceptance tests
- Every registered page and action is represented in the generated knowledge catalog.
- A newly created/edited/deleted/imported record is reflected in the next assistant query without reinstalling.
- Customer lookup handles exact, partial, duplicate, and Arabic spelling-variant matches safely.
- Overdue installments and monthly collection reports match the ERP's existing report calculations for the same filters.
- Treasury, sales, and debt answers match authoritative application calculations.
- A user without permission cannot retrieve restricted data or open restricted pages through chat.
- The seven example commands above are tested end-to-end, including ambiguity and confirmation paths.
- Off-topic questions (e.g. translation requests) never receive unrelated canned database responses.
- Model answers containing unsupported amounts, names, dates, source details, or internal identifiers are rejected.
- Cancel stops inference; AI load does not block ordinary ERP operations.
- Four installer targets pass build, hash, package-integrity, and offline smoke tests.
- Automated runtime-selection tests cover Windows 7, 8, 8.1, 10, and 11 for x86/x64 routing without treating simulated coverage as physical-device certification.
- Final release contains all required runtime/model/license/knowledge assets and one Arabic release note.

## Delivery policy
Develop on a dedicated branch. Do not merge to main or publish a release until code changes, CI matrix, and physical Windows compatibility checks are reviewed. Keep the ERP version label V9.4.17 R6.1 unchanged; identify the AI upgrade in release notes/build metadata only if the existing release policy permits it.
