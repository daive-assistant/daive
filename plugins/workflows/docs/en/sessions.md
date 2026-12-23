# Going on in a session

An **Action** step can send a message to an agent that an earlier step of the same run launched. Claude reads it in the same session, with all it knows already, and gives the agent's outputs again.

In the panel of the step, **Session** offers the steps whose session it can take, and **Message** is what Claude reads, with references. In the file:

```json
{
  "id": "revise",
  "kind": "action",
  "action": "agent:grill-specification",
  "session": "grill",
  "message": "Comments of the review:\n{{ review.comments }}"
}
```

- `session` is the id of the step that **opened** the session, never of another that goes on in it. `action` is the same agent.
- The step has no target nor inputs of its own: it keeps those of the step that opened the session.
- It is the same Claude Code session, in the same folder, with the same model and effort. The outputs the agent declares are asked again, and checked as the first time.
- What others wrote in the message is fenced, as in an agent's prompt.

## Which value a reference reads

Once `revise` ended well, `{{ grill.specification }}` is the specification **it** gave: the outputs of the step that opened a session are those of the last step that went on in it. `{{ revise.specification }}` is what `revise` itself gave, and `{{ grill.ok }}` still tells about `grill` alone.

So a **Repeat** reads the last version at each turn, the first one included:

```json
{
  "id": "revisions",
  "kind": "repeat",
  "until": "review.comments.count<1",
  "upTo": 5,
  "steps": [
    {
      "id": "review",
      "kind": "action",
      "action": "template:review-specification",
      "inputs": { "specification": "{{ grill.specification }}" }
    },
    {
      "id": "commented",
      "kind": "if",
      "cases": [
        {
          "when": "review.comments.count>0",
          "steps": [
            {
              "id": "revise",
              "kind": "action",
              "action": "agent:grill-specification",
              "session": "grill",
              "message": "Comments of the review:\n{{ review.comments }}"
            }
          ]
        }
      ]
    }
  ]
}
```

A step that fails changes nothing: the last version stays the one before it.

## When it cannot

The step fails, says why, and **If it fails** applies, when the step that opened the session did not end well, when the session is still at work (I wrote in it, for instance), or when Claude Code no longer has it.

What the message costs counts in the workflow's budget. In a try, **Run to here** sends the message to the session of the last try of the step that opened it: running it again adds a message to the same conversation, which remembers those of the tries before.
