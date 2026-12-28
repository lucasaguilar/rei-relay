REI-HELP-LIST: /env and /reloadprompts work but are missing from /help

Type: Bug    Priority: Low

Description
`/help` and tab completion are built from COMMANDS in src/cli/constants/chat.constants.ts.
`/env` and `/reloadprompts` are handled by miscCommands (src/chat/commands/misc-commands.ts), but
neither is in COMMANDS, so a user can't discover them. Nothing catches this: miscCommands.match()
compares against string literals, and no test compares them with COMMANDS.

Acceptance criteria
1. COMMANDS has an entry for `/env` ("show REI's environment variables") and one for
   `/reloadprompts` ("reload the prompt files from disk"), so both appear in /help and in tab
   completion.
2. The exact command names miscCommands matches (/reloadprompts, /clear, /tdd, /index, /help,
   /version, /env) come from one exported list in misc-commands.ts, and match() uses that list.
   /mode keeps its regex.
3. A test fails when a name in that list is missing from COMMANDS. It is run before the COMMANDS
   entries are added and shown to fail.
4. The existing tests over COMMANDS (src/chat/commands/command-syntax.test.ts,
   src/cli/constants/command-insert-text.test.ts) pass with the new entries.
5. npx tsc --noEmit and npx vitest run pass.

Out of scope
- Other command handlers: their match() is not a fixed list (some match dynamic names, like roles).
- What /env prints (that is REI-ENV-ALL).
- The format or order of the /help output.
