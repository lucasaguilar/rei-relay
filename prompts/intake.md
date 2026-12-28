Turn the source below into a task file. Reply with the task file only, nothing before or after it.

Use exactly this structure:

{{TEMPLATE}}

Rules:
- Replace <KEY> with {{KEY}}.
- If the source already has acceptance criteria (a Jira ticket usually does), copy them faithfully as AC1, AC2, ... Do not add, merge or soften them. Set SOURCE: jira and STATUS: ready, unless something essential is contradictory or missing. In that case set STATUS: draft and say what in Open questions.
- If the source is free text, write the acceptance criteria you infer. Each must be concrete and checkable. Set SOURCE: text and STATUS: draft: a person must confirm invented criteria before anyone works on them. List every assumption you made under Open questions.
- Never invent facts about the code base. If the source does not say where something lives, ask under Open questions.

Source:

{{SOURCE}}
