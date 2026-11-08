# Local rules v1

This is an original test-world ruleset, not a claim of compatibility with the original game's server.

- Map: 9×9 grid, start `(2,2)`, blocked cell `(4,3)`.
- NPCs: `guide` at `(3,2)` and `dummy` at `(4,4)`; interaction requires Manhattan distance ≤ 1.
- Combat: enemy starts at 30 HP; each turn deals 10 damage and receives 3 damage while alive; player starts at 100 HP.
- Protocol: JSON over loopback HTTP, schema version 1. Unknown original binary fields remain unimplemented.
