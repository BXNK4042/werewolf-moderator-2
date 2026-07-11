# Werewolf Moderator Architecture

## Presentation Layer

```text
UI
├── Game Screen
├── Night Action Panel
├── Day Discussion Panel
├── Voting Panel
├── Player List
├── Role Information
├── Moderator Controls
├── Timer
├── Game Log Viewer
├── Undo / Redo Buttons
└── Settings
```

⬇️

## Application Layer

```text
Game Controller
├── Receives UI actions
├── Dispatches commands to the engine
├── Returns updated state to the UI
├── Executes Undo/Redo requests
└── Coordinates all services
```

⬇️

## Domain Layer

```text
Werewolf Engine
├── Game State
│   ├── Players
│   ├── Roles
│   ├── Teams
│   ├── Phase
│   ├── Turn
│   ├── Alive Status
│   ├── Votes
│   ├── Effects
│   ├── Win Status
│   └── Metadata
│
├── Rule Engine
│   ├── Setup Rules
│   ├── Night Rules
│   ├── Day Rules
│   ├── Voting Rules
│   ├── Death Rules
│   ├── Win Conditions
│   └── Special Role Rules
│
├── Action Processor
│   ├── Validate Action
│   ├── Apply Action
│   ├── Generate Events
│   └── Update Game State
│
├── Phase Manager
│   ├── Game Start
│   ├── First Night
│   ├── Night
│   ├── Dawn
│   ├── Day
│   ├── Voting
│   ├── Execution
│   └── Game End
│
├── Role Manager
│   ├── Register Roles
│   ├── Execute Role Ability
│   ├── Passive Abilities
│   ├── Priority Resolution
│   └── Cooldowns
│
├── Event Generator
│   ├── Player Died
│   ├── Ability Used
│   ├── Vote Cast
│   ├── Phase Changed
│   ├── Game Ended
│   └── Notifications
│
└── Validation Engine
    ├── Can Perform Action
    ├── Target Validation
    ├── Phase Validation
    └── Rule Validation
```

⬇️

## History Layer

```text
Undo / Redo Engine
├── Snapshot Stack
├── Redo Stack
├── Record State
├── Undo
├── Redo
├── Restore State
└── Clear Future History
```

⬇️

## Persistence Layer

```text
Save System
├── Save Game
├── Load Game
├── Auto Save
├── Import
├── Export
└── Serialization
```

⬇️

## Infrastructure Layer

```text
Logger
├── Action Log
├── Error Log
├── Debug Log
└── Replay Log

Configuration
├── Game Settings
├── Role Settings
├── Timer Settings
└── House Rules

Random Service
├── Shuffle Roles
├── Random Player
└── Seeded Random

ID Generator
├── Game ID
├── Player ID
└── Event ID
```

---

# Data Flow

```text
UI
↓
Game Controller
↓
Werewolf Engine
↓
Validate Action
↓
Apply Rules
↓
Update Game State
↓
Generate Events
↓
Save Snapshot (Undo Engine)
↓
Persist (Optional)
↓
Return New State
↓
UI Re-render
```

---

# Undo Flow

```text
UI
↓
Game Controller
↓
Undo Engine
↓
Restore Previous Snapshot
↓
Werewolf Engine
↓
Replace Current State
↓
UI Re-render
```

---

# Redo Flow

```text
UI
↓
Game Controller
↓
Undo Engine
↓
Restore Next Snapshot
↓
Werewolf Engine
↓
Replace Current State
↓
UI Re-render
```

---

# Core Principle

```text
UI
    ↓
Game Controller
    ↓
Werewolf Engine
    ↓
Undo / Redo Engine
    ↓
Persistence (Optional)
```

## Design Principles

- The **UI** never modifies the game state directly.
- The **Game Controller** coordinates all operations.
- The **Werewolf Engine** is the single source of truth for all game rules and state.
- The **Undo / Redo Engine** only stores and restores game state history; it contains no game logic.
- The **Persistence Layer** only saves and loads data; it does not enforce rules.
- Every game action flows through the **Werewolf Engine** before the UI updates.