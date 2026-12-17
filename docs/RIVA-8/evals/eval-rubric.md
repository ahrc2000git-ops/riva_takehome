# Eval Rubric

## RIVA-8 Independent Evaluation — Backend Verification and Documentation

### Evaluation Standard

Independently assess the delivered work through source inspection, a full git-diff review, fresh real-process execution against Compose PostgreSQL, live HTTP probes, and inspection of the recorded evidence. Do not approve solely because README is polished, the E2E document contains PASS labels, or archived RIVA-7 results were green. Distinguish observed RIVA-8 evidence from historical claims and detect copied, hypothetical, stale, or internally inconsistent results.

Approval requires at least **90/100** and satisfaction of every critical gate. Critical failures cannot be offset by documentation quality or points elsewhere.

## Critical Gates

1. The `http` launch profile uses `http://localhost:5050`, and the literal `dotnet run --project riva_BookingService` starts there without an alternate `--urls` argument. No macOS system process needs to be stopped.
2. After the explicitly authorized destruction of only the disposable Compose volume, both cold start and API-only restart succeed. Each startup independently demonstrates the default two-item/five-total room envelope, all five rooms at `pageSize=50`, and exactly 15 users.
3. The current solution builds with zero warnings/errors, the complete real-PostgreSQL suite passes without skipped or weakened coverage, and the 13-case concurrency selection passes three consecutive times. Archived results alone earn no credit.
4. All ten `/v1` routes, both Swagger resources, the complete required status matrix, `Location` dereferencing, empty `204` bodies, RFC 7807 errors, and raw-body conflict privacy are verified against the live port-5050 process, not merely through in-memory tests.
5. All four required live concurrency scenarios occur against the live process and Compose database with genuine simultaneous requests and exact histograms: at least 20 overlapping POSTs yield one winner and only privacy-safe conflicts; two rooms both succeed; adjacent windows both succeed; duplicate DELETE yields one `204` and one `409`, with zero `500`s.
6. `docs/E2E-Verification.md` is a complete, credible observation log with consecutively numbered steps, exact requests, expected and actual outcomes, histograms, and accurate totals. Any unexecuted check represented as passing, missing live phase, or unresolved failed check is disqualifying.
7. README contains every required topic, accurately documents rooms pagination and port `5050`, names only the authorized AI products and roles, includes read-side caching and every other future-improvement item, and links the E2E and Improvements Roadmap documents. Every documented command and relative link must work.
8. The final diff is limited to `launchSettings.json`, `README.md`, and `docs/E2E-Verification.md`; no backend defect was concealed and no unrelated production/test/frontend change was introduced.
9. The implementation passes the complete Target Workspace instruction and full-git-diff audit described below.

## Scored Criteria — 100 Points

### 1. Portable Startup, Fresh Initialization, and Restart Evidence — 15 Points

- **3 points:** The only launch behavior change is the intended move to `http://localhost:5050`; Development and Swagger startup behavior remain intact, and documentation consistently uses the new URL.
- **4 points:** The evaluator can reproduce `docker compose down -v && docker compose up -d --wait` within the authorized local Compose scope, followed by literal-command cold startup with a healthy database and no readiness race or initializer failure.
- **4 points:** Cold-start observations prove bare rooms returns `200` with two items, `page=1`, `pageSize=2`, `totalCount=5`, and `totalPages=3`; the expanded page contains exactly five rooms; users contains exactly 15 entries. Names and deterministic IDs agree with the initializer.
- **4 points:** Restart stops only the API, preserves the Compose database, repeats startup with the same literal command, and repeats all three smoke checks with identical seed counts. A container/database recreation presented as an API-only restart does not satisfy this portion.

### 2. Build Health and Repeated Runtime Verification — 10 Points

- **4 points:** A clean current build completes with zero warnings and zero errors.
- **3 points:** The complete solution test run passes with no failed, skipped, disabled, or silently undiscovered areas; unit, direct SQL constraint, HTTP integration, and concurrency coverage remain present. The established 225-test baseline is preserved unless a fully explained repository state difference exists.
- **3 points:** Three consecutive no-build concurrency selections each pass 13/13 with no retries, flaky reruns, deadlock/pool failures, or reliance on historical output.

### 3. Independent Live Functional and Evidence Audit — 25 Points

- **5 points:** Live observations cover every one of the ten routes with its successful contract. The created booking returns a valid relative `Location`, dereferencing returns the same resource, active room/user/all-booking views contain the relevant data, and past returns its contracted array without overstating empty results.
- **4 points:** Both parent and single-slot cancellation return `204` with empty bodies. The slot scenario uses a real API-created upcoming booking/slot and follow-up evidence supports the expected parent/remaining-slot state.
- **4 points:** Separate live requests prove `400` for `+00:00`, off-grid `:07`, under 15 minutes, over 14 days, and past start. Unknown room, user, and booking IDs each produce `404`. Representative errors have the proper RFC 7807 media type and fields.
- **4 points:** A live occupancy conflict returns `409` with meaningful detail and a present, nonempty timestamp-window `conflicts` array. Raw-body inspection finds neither identity property names nor actual participant names/GUIDs. Schedule-read identity is not incorrectly treated as a privacy violation.
- **3 points:** `/swagger` and `/swagger/v1/swagger.json` both return live `200` responses with appropriate content, without adding a redundant Swagger test suite.
- **5 points:** The E2E log contains consecutively numbered, reproducible entries for every live request, including setup calls; exact requests and expected/actual evidence are specific enough to detect fabricated or status-only checks. Final step/pass/fail, route, matrix, concurrency, Swagger, and unexpected-`500` totals reconcile with the entries.

### 4. Live HTTP Concurrency Proof — 15 Points

- **6 points:** The single-room burst uses an explicitly recorded `N >= 20`, genuinely simultaneous pairwise-overlapping live POSTs, and exactly `1 × 201`, `(N-1) × 409`, zero `500`, zero missing/faulted requests, and no other status. Every conflict is RFC 7807, nonempty, and privacy-safe across participant identities. Reduced batches, sequential requests, retries, sleeps, or xUnit substitution are unacceptable.
- **3 points:** Two identical-window requests on different rooms both return `201`, demonstrating that unrelated rooms are not falsely conflicting.
- **3 points:** Two adjacent same-room requests both return `201`, demonstrating half-open boundary behavior under simultaneous live traffic.
- **3 points:** Two simultaneous DELETEs for one upcoming booking produce exactly one empty-body `204` and one RFC 7807/privacy-safe `409`, with zero `500` or other outcomes. Setup and complete observed status histograms are present in the live log.

### 5. README Completeness, Accuracy, and Reviewer Usability — 25 Points

- **5 points:** Quickstart includes working literal Compose, run, build, and test commands; prerequisites, repository-root context, database health waiting, ports, Swagger, Testcontainers behavior, and optional destructive-reset warning are accurate and concise.
- **4 points:** Seed documentation lists five correct rooms and 15 correct users, deterministic GUID schemes, idempotent startup behavior, and the deliberate exclusion of user creation/authentication. It does not imply cancellation ownership is already authorized.
- **5 points:** Concurrency documentation accurately explains active-slot-only partial GiST enforcement, half-open ranges, atomic transactions, room-scoped deadlock prevention, same-connection post-rollback conflict reads, and privacy. It gives sound reasons for rejecting SemaphoreSlim/application queues/cache correctness, check-then-insert, and duplicate parent GiST enforcement, and links Glossary plus ADRs 0001–0004.
- **5 points:** The API table contains all ten routes and correct success semantics. Rooms pagination, strict trailing-`Z` UTC, 15-minute grid/duration bounds, 14-day maximum, future creation, half-open splitting, RFC 7807, and privacy-safe `409` shape match actual behavior.
- **3 points:** Using AI attributes Gemini Neon to grilling, domain modeling, architecture planning, two-axis review, and `run_harness.py` orchestration, and Kimi K3.1 Pro to researcher/planner/tester/coder/evaluator execution. Checked/changed/rejected claims are supported by linked repository evidence; no additional tool/model is invented.
- **3 points:** Improvements include forward-only migrations, JWT/SSO plus cancellation ownership, room IANA timezones, pagination beyond rooms, rate limiting, structured observability, and read-side caching with safe write behavior. Links to `docs/E2E-Verification.md` and `docs/improvements/Improvements-Roadmap.md` are present and useful.

### 6. Command/Link Validation, Scope, and Repository-Conventions Audit — 10 Points

- **3 points:** Every README command is actually exercised as written and succeeds in its documented context. Every relative local Markdown target in both changed documents resolves, including all required docs and ADRs; no stale port-5000 instruction or false pagination example remains.
- **2 points:** Documentation is concise, internally consistent, human-readable, and grounded in the current controllers, initializer, Compose file, ADRs, and observed responses. Evidence clearly separates historical results from current execution.
- **5 points:** **Evaluator must audit the full git diff against all applicable Target Workspace instructions (`AGENTS.md` and `CLAUDE.md` if present).** Explicitly verify DRY compliance, reuse of existing helpers/fixtures rather than duplicated infrastructure where applicable, one-class-per-file organization, required file/method comments, thin controllers/focused services, parameterized snake_case SQL, scoped DI, logging/rethrow conventions, and other documented coding conventions. Because this ticket should touch no C# or tests, any such modification requires strong scrutiny and is normally a scope failure. Confirm the diff has exactly the three authorized files, no temporary verification scripts/dumps, no weakened tests, no unrelated edits, and no production workaround introduced to conceal a failed verification.

## Independent Holdout Verification Guidance

Begin with the complete diff and configuration review, then reproduce the fresh-volume startup and API-only restart using only the literal reviewer commands. Independently issue the room/user smoke requests rather than relying on recorded counts. Run the current build/full suite and three concurrency selections, retaining actual warning, discovery, and pass summaries.

Use fresh future UTC windows for an independent live walkthrough. Correlate `201` IDs and `Location` headers with subsequent GETs, inspect raw ProblemDetails rather than status codes alone, and verify conflict privacy against actual seeded participant identities. Exercise both cancellation routes and Swagger. During independent concurrency probes, prepare requests before a common release and compare complete status histograms; investigate transport failures and unexpected statuses rather than discarding them.

Finally, reconcile the submitted E2E document with observed behavior and its own totals, execute/extract every documented command and relative link, and repeat the full repository-instruction/diff audit. Any credible evidence that results were prewritten, copied from xUnit/archived runs, or marked passing without execution must block approval.
