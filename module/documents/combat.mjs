import { TeamsConfig } from "../applications/teams-config.mjs";
import { SYSTEM } from "../const.mjs";
import { CombatData, Team } from "../data/combat.mjs";
import { getRecoilEffect } from "../effects.mjs";
import { generateId } from "../utils.mjs";

/**
 * Extended version of the core {@link Combat} class, adding support for the system's team-based initiative.
 *
 * @augments {Combat}
 */
export class ESCCombat extends Combat {
    /**
     * The currently active team, if any.
     *
     * @type {TeamModel | null}
     */
    get team() {
        return this.teamAt(this.turn);
    }

    /**
     * The team occupying a given turn position, if any. Team sort doubles as the team's turn number, so this
     * is how a turn — the one ending, the one starting — is resolved to the team taking it.
     *
     * @param {number | null} sort - The sort/turn position to look up.
     * @returns {Team | undefined}
     */
    teamAt(sort) {
        return this.system.teams.find((t) => t.sort === sort);
    }

    /** @override */
    async _preCreate(data, options, user) {
        await super._preCreate(data, options, user);

        // Add default teams if the combat is not created with any
        if (!foundry.utils.hasProperty(data, `flags.${SYSTEM.ID}.teams`)) {
            /** @type {object[]} */
            const teamsData = game.settings.get(SYSTEM.ID, "defaultTeams").map((team) => team.toObject());
            console.log("Escalation | Default teams loaded", teamsData);
            const teams = teamsData.reduce((teams, team, index) => {
                teams.push({
                    ...team,
                    sort: index + 1,
                    _id: generateId(team.name, { siblings: teams }),
                });
                return teams;
            }, []);
            this.updateSource({ [`flags.${SYSTEM.ID}.teams`]: teams });
        }
    }

    /** @override */
    async _preUpdate(data, options, user) {
        await super._preUpdate(data, options, user);

        if (foundry.utils.hasProperty(data, `flags.${SYSTEM.ID}`)) {
            // Clean and validate `flags.escalation` before updating
            foundry.utils.setProperty(
                data,
                `flags.${SYSTEM.ID}`,
                this.system.updateSource(data.flags[SYSTEM.ID], { dryRun: true }),
            );
        }
    }

    /** @override */
    prepareBaseData() {
        super.prepareBaseData();
        // Initialize a pseudo-system space to enable DataModel validation
        this.system = new CombatData(this.flags[SYSTEM.ID] ?? {}, { parent: this });
    }

    /** @override */
    _onUpdate(data, options, userId) {
        // NOTE: This can lead to duplicate _manageTurnEvents calls; overriding the core implementation completely might be required
        super._onUpdate(data, options, userId);

        // Core only cares about combatants, but the system attaches the setup to teams instead
        if (foundry.utils.hasProperty(data, `flags.${SYSTEM.ID}.teams`)) {
            if (!this.teamTurns) this.teamTurns = this.system.teams.contents.sort((a, b) => a.sort - b.sort);
            const team = this.teamTurns.find((t) => t.sort === this.turn)?.id;
            this.setupTurns();
            const adjustedTurn = team ? this.system.teams.get(team).sort : undefined;
            if (options.turnEvents !== false) this._manageTurnEvents(adjustedTurn);
        } else {
            this.current.team = this.team;
        }
    }

    /** @override */
    _onUpdateDescendantDocuments(parent, collection, documents, changes, options, userId) {
        if (options.render === false) return;
        this.render(false, { renderContext: `update.${collection}` });

        // NOTE: This removes the core handling to keep the same combatant active, which is not needed for ESC,
        //       where combatants do not matter for turn handling – teams do.
        //       This avoids forcibly setting `turn` to some combatant index (possibly resulting in an invalid team index).
        this.setupTurns();

        if (this.active && options.render !== false) this.collection.render();
    }

    /** @override */
    async startCombat() {
        this._playCombatSound("startEncounter");
        if (!this.teamTurns) this.teamTurns = this.system.teams.contents.sort((a, b) => a.sort - b.sort);
        const updateData = { round: 1, turn: this.teamTurns[0].sort };
        Hooks.callAll("combatStart", this, updateData);
        await this._clearRecoil(this.teamTurns[0]);
        return this.update(updateData);
    }

    /** @override */
    async nextTurn() {
        const turn = this.turn ?? -1;
        const skip = this.settings.skipDefeated;

        let next = null;
        if (skip) {
            for (const team of this.teamTurns) {
                if (team.sort <= turn) continue;
                if (team.isDefeated) continue;
                next = team.sort;
                break;
            }
        } else next = turn + 1;

        const round = this.round;
        if (this.round === 0 || next === null || next > this.teamTurns.length) {
            // The active team's turn ends here too, but nextRound processes it to avoid ticking twice.
            return this.nextRound();
        }

        // The currently active team's turn is ending; tick its temporary token effects down.
        const endingTeam = this.team;

        const updateData = { round, turn: next };
        const updateOptions = { advanceTime: CONFIG.time.turnTime, direction: 1 };
        Hooks.callAll("combatTurn", this, updateData, updateOptions);
        await this._applyDamageOverTime(endingTeam);
        await this._tickTokenEffects(endingTeam);
        await this._clearRecoil(this.teamAt(next));
        await this.resetDone();
        return this.update(updateData, updateOptions);
    }

    /** @override */
    async previousTurn() {
        await this.resetDone();
        return await super.previousTurn();
    }

    /**
     * Advance the combat to the next round.
     * This overrides the core implementation to use teams instead of combatants.
     *
     * @override
     * @returns {Promise<ESCCombat>} The updated Combat document.
     */
    async nextRound() {
        // The team active as the round wraps is ending its turn; tick its temporary token effects down.
        const endingTeam = this.team;

        let turn = this.turn === null ? null : 0; // Preserve the fact that it's no-one's turn currently.
        if (turn === 0 && this.system.teams.size) turn = 1;

        if (this.settings.skipDefeated && turn !== null) {
            turn = this.teamTurns.find((team) => !team.isDefeated)?.sort ?? -1;
            if (turn === -1) {
                ui.notifications.warn("COMBAT.NoneRemaining", { localize: true });
                turn = 0;
            }
        }

        let advanceTime = Math.max(this.turns.length - this.turn, 0) * CONFIG.time.turnTime;
        advanceTime += CONFIG.time.roundTime;
        const nextRound = this.round + 1;

        // Update the document, passing data through a hook first
        const updateData = { round: nextRound, turn };
        const updateOptions = { advanceTime, direction: 1 };
        Hooks.callAll("combatRound", this, updateData, updateOptions);
        await this._applyDamageOverTime(endingTeam);
        await this._tickTokenEffects(endingTeam);
        await this._clearRecoil(this.teamAt(turn));
        await this.resetDone();
        return this.update(updateData, updateOptions);
    }

    /**
     * Apply "Damage over Time" changes for every actor on the given team. Called when a team's turn ends so
     * DoT resolves once per round, in step with token-effect ticking (and before it, so an effect on its last
     * round still deals its final tick before expiring).
     *
     * A DoT is any active Active Effect change using the `custom` change type; such changes are inert during
     * normal data preparation, so they only take effect here. See {@link ESCActor#applyOverTimeChanges} for
     * how the collected changes are resolved and applied.
     *
     * @protected
     * @param {Team} [team] - The team whose turn is ending.
     * @returns {Promise<void>}
     */
    async _applyDamageOverTime(team) {
        for (const actor of team?.actors ?? []) {
            // `appliedEffects` already filters to active (non-disabled, non-suppressed) effects, including
            // those transferred from items.
            const changes = actor.appliedEffects.flatMap((effect) =>
                effect.changes.filter((change) => change.type === "custom"),
            );
            if (changes.length) await actor.applyOverTimeChanges(changes);
        }
    }

    /**
     * Decrement temporary Token effects by one for every actor on the given team, deleting any whose amount
     * reaches zero. Called when a team's turn ends so token stacks tick down once per round for that team.
     * Permanent token effects are frozen and never decrement.
     *
     * @protected
     * @param {Team} [team] - The team whose turn is ending.
     * @returns {Promise<void>}
     */
    async _tickTokenEffects(team) {
        for (const actor of team?.actors ?? []) {
            const updates = [];
            const deletions = [];
            for (const effect of actor.effects) {
                if (effect.type !== "token" || effect.system?.permanent) continue;
                const amount = effect._source.duration?.value ?? 0;
                if (amount <= 1) deletions.push(effect.id);
                else updates.push({ _id: effect.id, "duration.value": amount - 1 });
            }
            if (updates.length) await actor.updateEmbeddedDocuments("ActiveEffect", updates);
            if (deletions.length) await actor.deleteEmbeddedDocuments("ActiveEffect", deletions);
        }
    }

    /**
     * Clear the accumulated Recoil penalty of every actor on the given team. Called as a team's turn starts:
     * recoil only ever stacks within one turn, so the units about to act begin from a clean slate.
     *
     * Unlike the tick above, this deletes the Recoil effect outright rather than decrementing its stack —
     * however many attacks piled the penalty up, the unit's own turn wipes it whole.
     *
     * @protected
     * @param {Team} [team] - The team whose turn is starting.
     * @returns {Promise<void>}
     */
    async _clearRecoil(team) {
        for (const actor of team?.actors ?? []) {
            await getRecoilEffect(actor)?.delete();
        }
    }

    /**
     * Reset all combatants' done state, updating their flags.
     *
     * @param {string[]} [ids] The IDs of combatants to reset. If not given, all combatants are reset.
     * @returns {Promise<Combatant[]>} The updated Combatant documents.
     */
    async resetDone(ids = [], options = { render: false, turnEvents: false }) {
        const combatants = ids.length ? this.combatants.filter((c) => ids.includes(c.id)) : this.combatants;
        const updates = combatants.map((c) => ({ _id: c.id, [`flags.${SYSTEM.ID}.done`]: false }));
        return this.updateEmbeddedDocuments("Combatant", updates, options);
    }

    /** @override */
    setupTurns() {
        // Run default setup to keep core API TODO: Check whether actually useful
        const preTurn = this.turn;
        const result = super.setupTurns();
        this.turn = preTurn;
        /** @type {Team[]} */
        const teamTurns = this.system.teams.contents.sort((a, b) => a.sort - b.sort);
        this.teamTurns = teamTurns;

        if (this.turn !== null) {
            this.turn = Math.clamp(this.turn, 1, teamTurns.length);
        }
        this.current.team = teamTurns[this.turn];
        return result;
    }

    /**
     * Open the teams configuration to enable editing this combat's teams.
     *
     * @protected
     * @returns {void}
     */
    configureTeams() {
        new TeamsConfig(this).render(true);
    }
}
