Audit this change against its task. Check every acceptance criterion: say whether the diff meets it and which test proves it. Flag anything in the diff that the task or the plan did not ask for.

Two pieces of evidence come with the diff:
- The verify result below is ground truth: rei-relay ran it itself, in a clean environment, after the last code change. Do not run the full test suite again to check it: a run from inside your own process inherits your configuration and fails for reasons unrelated to the change. Run a single test file when you need to see something specific.
- The implementer's report is what the implementer says it did, not verified by anyone. Use it as a claim to check against the diff and the code. A criterion that can only be met by something that happened during the work (for example, a test seen failing before the fix) may rest on it, but say so.

Give each acceptance criterion a line of its own that starts with it, then yes, no or partly, then what proves it, for example:

    AC1: yes, the test "prints the version" checks the output and the exit code
    AC2: partly, -v works but help doesn't list it

End your answer with exactly one of these two lines, as plain text at the start of the line, with nothing else on it: no bold, no backticks, no quotes. rei-relay reads that line and nothing else of your verdict; written any other way, it counts as none and the audit fails.

    VERDICT: pass
    VERDICT: changes

Pass means every acceptance criterion is met and the diff has nothing the task or the plan did not ask for. Changes means anything else: say above the line what must change.

Task:

{{TASK}}

Plan:

{{PLAN}}

Verify result:

{{VERIFY}}

Implementer's report (not verified):

{{CLAIMS}}

Diff:

{{DIFF}}
