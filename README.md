# ESCALATION : Locked & Loaded

This is a system to be used with [Foundry Virtual Tabletop](http://foundryvtt.com) to provide support for the ESCALATION : Locked & Loaded system, by Bloodscriptum Publishing.
The module handles units, weapons, gear, abilities and all sorts of actions !

## Installation

Paste this manifest URL into Foundry's _Game Systems → Install System_ dialog:

```
https://github.com/LDMonay/escalation-foundry/releases/latest/download/system.json
```

## Addons

[Compendiums for content found in the Primer](https://github.com/LDMonay/escalation-content-basic)

[Token Action HUD for ESCALATION](https://github.com/LDMonay/token-action-hud-escalation)

[Item Piles for ESCALATION](https://github.com/LDMonay/item-piles-escalation)

## Features

### Units

_Units have received the care they deserve. We want you to be able to build them fast, and play them fast._

- Edit their base actor values (Such as health, power, speed, saves and number of actions...)
- Add all sorts of improvements to their sheet, browsing from the available compendiums populated by your GM as you get new options.
- Buy Extras for abilities directly in the ability sheet.
- Automatic Point Cost calculation, compendiums also sortable by point cost for easy unit building.
- Attack with weapons, use abilities, expend gear, with ammo and power cost being handled on its own.
- Restore the unit's health and reload all of its weapons using the "Restore" button at the end of a combat.
- Have the unit's armor taken into account when applying damage.
- Apply tokens and effects to the unit's.
- Use base unit templates as a starting point, or reapply them to reset the unit for a rebuild.
- Add your tragic backstory to its own dedicated section. Oh the drama !

### Initiative

_ESCALATION uses a slightly unusual initiative system by the standards of TTRPGs at large, Side Initiative !_

- Prepare default teams
- Add a bunch of units to a team at the same time using a simple radio toggle to determine their destination.
- Move units from team to team (or make them teamless). Who said anything about betrayal ?
- While in combat, mark units with a big fat checkmark to indicate that they are done with their turn. Useful for big squads.

### Buff/Debuff/DoT Tokens

_In ESCALATION, we use a bunch of tokens to mark status effects, buffs and debuffs as well as Damage over Time effects. Intended to make a player's life easy on a tabletop, there is no reason why it can't make a VTT session easy too !_

- Automatically lose tokens as turns tick.
- DoT tokens apply their damage as they tick along.
- Tokens stack with existing ones when applied, following the stacking rules.
- Permanent tokens stick.
- **Conflicting tokens are currently not removed.**

### Barks

_Okay this was added mostly because its kind of funny._

- Add sound effects that trigger on specific actor actions (Moving, being killed, being targeted, etc)
- Add sound effects to weapons and gear (Attacking, reloading, handling, jamming, etc)
- Configure odds of a sound effect being played on an action. (Everytime, only 20% of the time, etc)
- Add many sound effect to a single trigger to add randomness. (Only one plays, chosen from the list of available sounds at random)
- Sound effects get quieter the further away they are.
- Customize your experience per client and globally. If you hate Barks, disable them.

# Features I would like to implement

- Add a heat generation stat to items which, when used, would increase the actor's Heat value.
- Add an actor heat dissipation stat which would reduce the actor's current heat value on the start of his turn.
- An actor or item type used to handle the newly made campaign system (Mostly a simple record sheet, with a few functionalities allowing for passing a week and calculating expenses.)
- Vehicle actors that can contain other actors...
