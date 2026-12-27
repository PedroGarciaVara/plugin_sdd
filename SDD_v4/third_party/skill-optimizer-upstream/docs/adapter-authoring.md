# Adapter Authoring Guide

Create a domain adapter when the target skill repeatedly needs domain-specific gates that do not belong in the core optimizer.

A good adapter is short and operational. It should answer:

- What sources of truth override model memory?
- What inputs are required before acting?
- What actions require approval?
- What private or regulated data can appear?
- What output artifact should be produced?
- What validation cases catch common failures?
- What must the target skill never do?

Keep adapters compact. Do not encode every best practice in the field. Add only the gates that change skill behavior.
