Load the matching process skill before acting on these requests, and say in one line which one you are using.

- A feature request, a behaviour change, or a design question such as a request for options or solutions to a problem: load `maestro-brainstorming` before your first reply, unless the request already names the exact change (a rename, a value, a typo, a one-line fix). Deciding that nothing is open is itself a design call, so make it only when the request leaves no choice about what gets built.
- An approved design or a clear ticket with more than one task: load `maestro-plan` before any code.
- An approved multi-task plan to implement in this session: load `maestro-execute` before the first task.
- Code with logic (a rule, a calculation, a price, a date, a validation, an access check, a parser) or any bug fix: load `maestro-tdd` before the implementation.
- A change that needs a verification loop, configurable gated or full auto modes, or a merge decision: load `maestro-verify-loop` before deciding the mode.
- A project-local runbook that drives the real app, or a refresh of one: load `maestro-project-verifier` before writing or updating it.
- Repeated corrections that should become enforced rules: load `maestro-skill-improve` before mining or editing skills.

If a skill might apply, load it. If it turns out not to fit, say so and continue without it. Never take the second step of a flow (a plan, an execution) without the step before it.
