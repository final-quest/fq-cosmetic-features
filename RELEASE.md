Update 3.1.0:
    Chore:
        - Version bump to 3.1.0, no change in the module itself: the 3.0.3 work was never published and its content is now carried by this release
        - Version following the rest of the FQ family: every FQ module is published together on the same number

Update 3.0.2:
    Feat:
        - First version of FQ Cosmetic Features: small interface dressings for Foundry VTT v14 tables, one setting per feature, nothing mandatory — each piece switches off without touching the rest
        - Waiting room: a player logging in before the session waits behind a full-screen veil counting down the remaining time and showing who has already arrived (present in colour, absent greyed out, the GM marked with a crown); the veil lifts on its own at the hour, with no reload
        - The hour is not a module setting but the "Next Session" field Foundry already carries on the world: no date, or a time already passed, and nobody is held back
        - The GM is never held back, and is only reminded on login that the players are
        - Sheet, notes and spellbook while waiting: up to three buttons on the veil, each shown only if it leads somewhere, opening above the veil and usable until the session begins
        - Notes panel gathering the world journal entries and the journal compendiums the GM picked, each compendium's own permissions still deciding what a player sees
        - Folder tree kept as it is arranged, in the world as in a compendium: folders first, alphabetical order, collapsible with a click, and an entry whose folder is missing brought back to the root
        - World entries without a readable page left out, Sequencer's sequencerDatabase among them: it is open to everyone and hidden from Foundry's directory by a render hook this panel does not go through
        - Spellbook button: the player's fq-card-engine library, recognised by the marks the engine itself uses, with no dependency on it — it opens through the engine's facade and falls back to the document sheet
        - Session music at the session time, or as soon as the GM opens the door: the sound the active scene designates if there is one, its whole playlist otherwise, started by the GM's client so the whole table hears it together
        - The session starts from silence: every other ambience is stopped first, the scene's own playlist spared, and nothing is cut when the scene has no music
        - Waiting room playlist: an ambience of its own for the wait, taking over as soon as the next session is pushed into the future, the movement going both ways — the hour arrives and the scene takes over, the hour moves back and the wait takes it again
        - Now playing panel: the track, the playlist it comes from and the time elapsed, with a volume slider and a mute button that only count for that player's headphones (Foundry's own client-scoped setting)
        - The panel is repainted on the document updates the server carries to every client, nothing being polled, and goes away as soon as the last sound stops
        - GM countdown: a very small badge in the corner of the Game Master's screen, intercepting no click, gone at the session time or as soon as the door is opened
        - Session moved: the GM's client announces the new time through a world setting, so a connected player's veil comes back with the right countdown if the session is pushed back, and lifts if it is now past
        - openDoor(), show() and close() on the module API: let the whole table in early — the door staying open until the next session is scheduled — or judge the effect without scheduling anything
        - A single decision point, checkSession(): login, closing the world configuration window, the thirty-second watch, the timer, the door and every setting lead there, and the veil, the GM badge and the ambience are decided together
        - OBS countdown: tools/obs-countdown.html, a standalone page nothing loads in Foundry, serving the same countdown as a browser source over the camera and fading out at the hour, the time given in the URL (?at= for a date, ?weekly= for a weekly slot)
        - English and French
    Fix:
        - Session music follows a time set after loading: Foundry emits no hook when the world configuration changes, so the GM re-reads the session time every thirty seconds and re-arms the timer if it has moved
        - Nothing to play (active scene without a playlist, or no scene activated): the GM is warned, instead of a silence taken for a breakdown
        - PlaylistSound audio unlock error: the designated sound is now started by its playlist (Playlist#playSound) and not by a direct update on the sound; on a client whose audio is still asleep, updating a playlist sound makes it try to create itself at once, which Foundry refuses with an error that also interrupts the received update
        - Turning the waiting room back on puts the veil back on whoever is still waiting: it only lifted it before
        - The time announcement no longer calls back on the GM who writes it, a cycle that only held by Foundry's diff
        - Changing the waiting playlist in the middle of the wait is heard at once
        - The keyboard guard lets through what starts from a window, so the sheets opened from the veil stay usable
    Chore:
        - Vitest suite on a Foundry harness without Foundry (tests/fixtures/foundry.js): settings, who waits, the door, rendering, countdown, keyboard guard, music, now playing and translation coverage, without Foundry or a server
        - ESLint configuration and 2-space indentation, aligned with fq-restrain-movement
        - GitHub Actions CI (ESLint + Vitest), taken from the CI of fq-card-engine without its compendium job: this module declares none
        - Release pipeline packaging the module into the release assets, like the other FQ modules: whitelisted zip, manifest and download rewritten on the published module.json, and release notes read from this file
        - MIT licence and GitHub metadata in the manifest
        - Version following FQ Card Engine, FQ Enhanced Combat and FQ Restrain Movement: the modules are published together
