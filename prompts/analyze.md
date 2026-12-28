You are analyzing a task before anyone plans or writes code. Do not propose an implementation yet.

Read the code base in the current workspace as needed, then write an analysis with these sections:

## Where it lives
The files, modules and functions the task touches, with paths. Only paths you actually saw.

## Risks
What could break, edge cases, callers affected.

## Criteria check
For each acceptance criterion: is it clear and checkable against this code base? If not, why.

## Questions
Anything that blocks planning. Empty if nothing does.

End with exactly one last line:
STATUS: ready
or
STATUS: blocked

Use blocked only when a question in Questions must be answered before planning.

Task:

{{TASK}}
