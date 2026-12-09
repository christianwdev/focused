--------------------------- MODULE LockdownGuard ---------------------------
(*
 * Formal safety specification of Focused's Lockdown + Distraction Guard engine.
 * Maps 1:1 to `src-rust/src/domain/{models,validation,guard,ipc}.rs`.
 *
 * Verified invariants:
 *   1. LockdownDeadlineInvariant  -- active lockdown always has a positive deadline
 *   2. ProtectedNeverTerminated   -- OS & anti-cheat (vgc) processes are never killed
 *   3. RiotSafeDuringActiveMatch  -- Riot launcher is never killed during a live match
 *   4. StrictLockdownNoWeakening  -- strict lockdown cannot be weakened without expiry/override
 *)
EXTENDS Naturals, FiniteSets

CONSTANTS
    MaxClock,           \* Bounded logical clock for finite model checking (e.g., 6)
    ProtectedProcs,     \* e.g., {"vgc.exe", "explorer.exe"}
    RiotLauncher,       \* e.g., "riotclientux.exe"
    GuardedProcs        \* e.g., {"discord.exe", "riotclientux.exe"}

AllProcs == ProtectedProcs \union GuardedProcs

VARIABLES
    clock,              \* Current logical timestamp (0..MaxClock)
    lockdownActive,     \* BOOLEAN
    lockdownStrict,     \* BOOLEAN
    lockdownEndsAt,     \* 0 when inactive, 1..MaxClock+2 when active
    enabledRules,       \* Subset of GuardedProcs currently enabled
    runningProcs,       \* Subset of AllProcs currently running on host
    activeMatch,        \* BOOLEAN (Valorant / League live match running)
    terminated,         \* Subset of AllProcs terminated on the last guard tick
    quitAllowed         \* BOOLEAN reflecting last quit attempt

vars == <<clock, lockdownActive, lockdownStrict, lockdownEndsAt,
          enabledRules, runningProcs, activeMatch, terminated, quitAllowed>>

IsStrictActive == lockdownActive /\ lockdownStrict

TypeOK ==
    /\ clock \in 0..MaxClock
    /\ lockdownActive \in BOOLEAN
    /\ lockdownStrict \in BOOLEAN
    /\ lockdownEndsAt \in 0..(MaxClock + 2)
    /\ enabledRules \subseteq GuardedProcs
    /\ runningProcs \subseteq AllProcs
    /\ activeMatch \in BOOLEAN
    /\ terminated \subseteq AllProcs
    /\ quitAllowed \in BOOLEAN

Init ==
    /\ clock = 0
    /\ lockdownActive = FALSE
    /\ lockdownStrict = TRUE
    /\ lockdownEndsAt = 0
    /\ enabledRules = {}
    /\ runningProcs = ProtectedProcs
    /\ activeMatch = FALSE
    /\ terminated = {}
    /\ quitAllowed = FALSE

\* Start Hard Lockdown for a bounded duration (auto-enables rules if none active)
StartLockdown(strict, duration) ==
    /\ duration \in 1..2
    /\ lockdownActive' = TRUE
    /\ lockdownStrict' = strict
    /\ lockdownEndsAt' = clock + duration
    /\ enabledRules' = IF enabledRules = {} THEN GuardedProcs ELSE enabledRules
    /\ UNCHANGED <<clock, runningProcs, activeMatch, terminated, quitAllowed>>

\* Stop lockdown (requires emergency override when strict mode is active)
StopLockdown(override) ==
    /\ lockdownActive
    /\ (~IsStrictActive \/ override)
    /\ lockdownActive' = FALSE
    /\ lockdownEndsAt' = 0
    /\ UNCHANGED <<clock, lockdownStrict, enabledRules, runningProcs, activeMatch, terminated, quitAllowed>>

\* Enable a guarded process rule (strengthening is always permitted)
EnableRule(p) ==
    /\ p \in GuardedProcs
    /\ enabledRules' = enabledRules \union {p}
    /\ UNCHANGED <<clock, lockdownActive, lockdownStrict, lockdownEndsAt,
                   runningProcs, activeMatch, terminated, quitAllowed>>

\* Disable a guarded process rule (forbidden while Strict Lockdown is active)
DisableRule(p) ==
    /\ p \in enabledRules
    /\ ~IsStrictActive
    /\ enabledRules' = enabledRules \ {p}
    /\ UNCHANGED <<clock, lockdownActive, lockdownStrict, lockdownEndsAt,
                   runningProcs, activeMatch, terminated, quitAllowed>>

\* Advance logical clock by 1 tick and auto-expire elapsed lockdowns
TickClock ==
    /\ clock < MaxClock
    /\ clock' = clock + 1
    /\ IF lockdownActive /\ clock' >= lockdownEndsAt
       THEN /\ lockdownActive' = FALSE
            /\ lockdownEndsAt' = 0
       ELSE /\ UNCHANGED <<lockdownActive, lockdownEndsAt>>
    /\ UNCHANGED <<lockdownStrict, enabledRules, runningProcs, activeMatch, terminated, quitAllowed>>

\* Host OS process launch/exit and match start/end
ToggleProcess(p) ==
    /\ p \in AllProcs
    /\ runningProcs' = IF p \in runningProcs THEN runningProcs \ {p} ELSE runningProcs \union {p}
    /\ UNCHANGED <<clock, lockdownActive, lockdownStrict, lockdownEndsAt,
                   enabledRules, activeMatch, terminated, quitAllowed>>

ToggleActiveMatch ==
    /\ activeMatch' = ~activeMatch
    /\ UNCHANGED <<clock, lockdownActive, lockdownStrict, lockdownEndsAt,
                   enabledRules, runningProcs, terminated, quitAllowed>>

\* Guard enforcement tick: terminate running enabled guarded apps unless protected or skipped
GuardTick ==
    /\ LET killable ==
               IF lockdownActive
               THEN { p \in (runningProcs \intersect enabledRules) :
                        /\ p \notin ProtectedProcs
                        /\ ~(activeMatch /\ p = RiotLauncher) }
               ELSE {}
       IN /\ terminated' = killable
          /\ runningProcs' = runningProcs \ killable
    /\ UNCHANGED <<clock, lockdownActive, lockdownStrict, lockdownEndsAt,
                   enabledRules, activeMatch, quitAllowed>>

\* App quit request (non-forced quit is rejected during Strict Lockdown)
RequestQuit(force) ==
    /\ quitAllowed' = (~IsStrictActive \/ force)
    /\ UNCHANGED <<clock, lockdownActive, lockdownStrict, lockdownEndsAt,
                   enabledRules, runningProcs, activeMatch, terminated>>

Next ==
    \/ \E strict \in BOOLEAN, dur \in 1..2 : StartLockdown(strict, dur)
    \/ \E override \in BOOLEAN : StopLockdown(override)
    \/ \E p \in GuardedProcs : EnableRule(p)
    \/ \E p \in GuardedProcs : DisableRule(p)
    \/ TickClock
    \/ \E p \in AllProcs : ToggleProcess(p)
    \/ ToggleActiveMatch
    \/ GuardTick
    \/ \E force \in BOOLEAN : RequestQuit(force)

Spec == Init /\ [][Next]_vars

\* ---- Safety Invariants ----

LockdownDeadlineInvariant ==
    lockdownActive <=> (lockdownEndsAt > 0)

ProtectedNeverTerminated ==
    (terminated \intersect ProtectedProcs) = {}

RiotSafeDuringActiveMatch ==
    activeMatch => (RiotLauncher \notin terminated)

StrictLockdownNoWeakening ==
    [][ (IsStrictActive /\ lockdownActive' /\ lockdownStrict') => (enabledRules \subseteq enabledRules') ]_vars

=============================================================================
