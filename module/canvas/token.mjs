import { clickedTriggerFor, selectedTriggerFor, triggerActorBark } from "../barks.mjs";
import { SYSTEM } from "../const.mjs";

const SPEED_BAND_COLORS = {
    green: 0x4caf50,
    yellow: 0xffd54a,
    orange: 0xffa000,
};

/**
 * Placement of the dedicated "current stance" icon within the token, expressed as fractions of the
 * token's size. The stance is drawn larger than regular status effects and anchored to the token's
 * bottom-right corner so it reads clearly to all players.
 */
const STANCE_DISPLAY = {
    size: 0.45, // Icon size as a fraction of the token's smaller dimension.
    margin: 0.03, // Inset from the bottom-right corner, as a fraction of token size.
};

/**
 * Size of the "large" overlay effect icon (e.g. the DEFEATED/status cover icon), as a fraction of the
 * token's smaller dimension. Overrides core's default of 0.6.
 */
const OVERLAY_DISPLAY_SIZE = 0.8;

/**
 * Vertical scale applied to the token attribute (resource) bars. Core sizes bars at roughly 8px on a
 * standard grid, which reads thin on our pawns; the bars are scaled up rather than reimplemented so the
 * rest of core's bar geometry stays in sync across Foundry updates.
 */
const BAR_DISPLAY_SCALE = 1.5;

/**
 * Fill color for the vigor overlay drawn on the health bar. Vigor is a separate pool that depletes
 * before health, so it is rendered as a slim stripe over the front (left) portion of the health bar.
 */
const VIGOR_BAR_COLOR = 0x4da6ff;

/**
 * Height of the vigor stripe as a fraction of the health bar's height. Kept slim so the underlying health
 * color remains visible beneath the vigor-covered portion of the bar.
 */
const VIGOR_BAR_HEIGHT_RATIO = 0.4;

export class ESCToken extends foundry.canvas.placeables.Token {
    /**
     * Whether a "Selected" bark is armed for the current click: set when this client newly controls its own
     * pawn with a left click, fired on release ({@link ESCToken#_onUnclickLeft}) only if no drag intervened,
     * and cleared when a drag begins ({@link ESCToken#_onDragLeftStart}). This keeps "Selected" to genuine
     * left-click selections and suppresses it when a pawn is grabbed purely to drag-move it in one motion.
     *
     * @type {boolean}
     */
    #selectBarkPending = false;

    /**
     * Permit the left-click permission unconditionally so {@link ESCToken#_onClickLeft} also receives clicks
     * on pawns this client cannot control (needed to fire the "Clicked" barks). Control itself is unaffected:
     * {@link foundry.canvas.placeables.PlaceableObject#control} re-checks `_canControl`, and `_onClickLeft`
     * refuses the click for non-owned pawns so selection/deselection stays vanilla.
     *
     * @override
     * @returns {MouseInteractionManager|null}
     */
    _createInteractionManager() {
        const manager = super._createInteractionManager();
        if (manager) manager.permissions.clickLeft = true;
        return manager;
    }

    /**
     * A left-click on a pawn this client does not control fires the disposition-based "Clicked" bark and is
     * then refused (returning `false`) so control/selection behaves exactly as it would vanilla. A click that
     * newly selects one of the client's own pawns arms the "Selected" bark, deferred to release so a click
     * that turns into a drag-move does not bark.
     *
     * @override
     * @param {PIXI.FederatedEvent} event - The originating click event.
     * @returns {boolean|void}
     */
    _onClickLeft(event) {
        if (game.activeTool === "select" && !this.actor?.isOwner) {
            triggerActorBark(this.actor, clickedTriggerFor(this.document), { token: this });
            return false; // "refused": leaves control/deselection to the canvas exactly as vanilla
        }
        const wasControlled = this.controlled;
        const result = super._onClickLeft(event);
        if (!wasControlled && this.controlled) this.#selectBarkPending = true;
        return result;
    }

    /**
     * Fire the armed "Selected" bark on click release. A drag-move never reaches here (it concludes at
     * {@link ESCToken#_onDragLeftDrop}), so this only plays for pure click selections.
     *
     * @override
     * @param {PIXI.FederatedEvent} event - The originating unclick event.
     */
    _onUnclickLeft(event) {
        const result = super._onUnclickLeft(event);
        if (this.#selectBarkPending) {
            this.#selectBarkPending = false;
            triggerActorBark(this.actor, selectedTriggerFor(this.actor), { token: this });
        }
        return result;
    }

    /**
     * Beginning a drag disarms the pending "Selected" bark: the pawn was grabbed to move it, not merely to
     * select it.
     *
     * @override
     * @param {PIXI.FederatedEvent} event - The originating drag-start event.
     */
    _onDragLeftStart(event) {
        this.#selectBarkPending = false;
        return super._onDragLeftStart(event);
    }

    /**
     * A completed drag-drop of this pawn fires the "Moving" bark for the acting player. Keyboard nudges and
     * programmatic moves change the token without a drag, so they do not bark.
     *
     * @override
     * @param {PIXI.FederatedEvent} event - The originating drag-drop event.
     */
    _onDragLeftDrop(event) {
        const result = super._onDragLeftDrop(event);
        triggerActorBark(this.actor, "moving", { token: this });
        return result;
    }

    /**
     * Draw a single attribute (resource) bar, then scale it vertically so the bars read at a comfortable
     * size on our pawns. Core draws the bar natively (keeping its coloring, fill, and border logic); this
     * only stretches the result and re-anchors the lower bar, which core pins to the token's bottom edge.
     *
     * @override
     */
    _drawBar(number, bar, data) {
        const drawn = super._drawBar(number, bar, data);

        // Use local bounds (scale-independent) rather than `bar.height`/`bar.width`, which multiply by the
        // current `scale.y`. The bar object is reused across redraws, so on edits our previous scale is
        // still applied and those getters would report the inflated size — causing the bar to creep upward.
        const bounds = bar.getLocalBounds();
        const bh = bounds.height;

        // Overlay the vigor pool on the front of the health bar. Core has already cleared and redrawn the
        // bar geometry, so drawing here appends on top; the vigor stripe scales with the bar below.
        this._drawVigorOverlay(data, bar, bounds.width, bh);

        bar.scale.set(1, BAR_DISPLAY_SCALE);

        // The lower bar (number 0) grows downward from its top-left origin; shift it up so its bottom
        // edge stays flush with the token's bottom edge where core placed it.
        if (number === 0) bar.position.y -= (BAR_DISPLAY_SCALE - 1) * bh;
        return drawn;
    }

    /**
     * Draw the actor's vigor pool as a slim stripe along the top of the front (left) portion of the health
     * bar. Vigor depletes before health, so it reads as sitting "in front of" the remaining health,
     * while the health color stays visible below the stripe. Its width is scaled to `health.max` so a vigor
     * point occupies the same width as a health point.
     *
     * @param {object} data   The bar attribute data returned by {@link Token#getBarAttribute}.
     * @param {PIXI.Graphics} bar   The bar graphics being drawn into.
     * @param {number} bw   The native (unscaled) width of the drawn bar.
     * @param {number} bh   The native (unscaled) height of the drawn bar.
     */
    _drawVigorOverlay(data, bar, bw, bh) {
        if (data?.attribute !== "health") return;

        const vigor = this.actor?.system?.vigor;
        if (!vigor?.isUsed) return;
        const value = Number(vigor?.value);
        const max = Number(data?.max);
        if (!(value > 0) || !(max > 0)) return;

        const pct = Math.clamp(value / max, 0, 1);
        const stripeHeight = bh * VIGOR_BAR_HEIGHT_RATIO;
        // Stroke the stripe with the same black border core uses for the bar fills (thickness scales with bar
        // height, matching core's `clamp(bh / 8, 1, 2)`). Because the stroke is centered on the path, the
        // stripe's top and left edges land on the health bar's own border — restoring it seamlessly — while
        // the bottom edge reads as a clean divider between the vigor stripe and the health color below.
        const stroke = Math.clamp(bh / 8, 1, 2);
        bar.lineStyle(stroke, 0x000000, 1.0)
            .beginFill(VIGOR_BAR_COLOR, 1.0)
            .drawRoundedRect(0, 0, pct * bw, stripeHeight, 2)
            .endFill();
    }

    /**
     * Draw effects, adding specific ones not part of the core implementation (e.g. the non-temporary stance,
     * which is rendered separately in an enlarged, dedicated position — see {@link ESCToken#_refreshEffects}).
     *
     * Overrides the protected `_drawEffects` (not the public `drawEffects`) so the custom effects are drawn
     * on the initial token draw as well — `Token#_draw` calls `_drawEffects` directly.
     * Synced with Foundry 14.
     *
     * @override
     */
    async _drawEffects() {
        if (!this.effects) return super._drawEffects();

        const wasVisible = this.effects.visible;
        this.effects.visible = false;
        this.effects.removeChildren().forEach((c) => c.destroy());
        this.effects.bg = this.effects.addChild(new PIXI.Graphics());
        this.effects.bg.visible = false;
        this.effects.overlay = null;
        this.effects.stance = null;

        // Categorize new effects.
        // v14 draws icons from `appliedEffects` filtered by the `showIcon` property (status effects created via
        // `fromStatusEffect` are stamped `showIcon: ALWAYS`), rather than v13's `temporaryEffects` — which now
        // only includes effects with a real duration and so would hide our duration-less statuses. The active
        // stance is excluded here because it is drawn separately, enlarged (see `_refreshEffects`).
        const SHOW_ICON = CONST.ACTIVE_EFFECT_SHOW_ICON;
        const stanceEffect = this.actor?.system?.stance ?? null;
        const tokenEffects = this.document?.effects ?? [];
        const actorEffects =
            this.actor?.appliedEffects.filter(
                (f) =>
                    f !== stanceEffect &&
                    (f.showIcon === SHOW_ICON.ALWAYS || (f.showIcon === SHOW_ICON.CONDITIONAL && f.isTemporary)),
            ) ?? [];
        // Include done overlay
        let overlay = this.combatant?.system?.done
            ? { src: `systems/${SYSTEM.ID}/icons/check-mark.svg`, tint: "7ED321" }
            : { src: this.document.overlayEffect, tint: null };

        // Draw status effects
        if (tokenEffects.length || actorEffects.length) {
            const promises = [];

            // Draw actor effects first
            for (const f of actorEffects) {
                if (!f.img) continue;
                const tint = Color.from(f.tint ?? null);
                if (f.getFlag("core", "overlay")) {
                    if (overlay) promises.push(this._drawEffect(overlay.src, overlay.tint));
                    overlay = { src: f.img, tint };
                    continue;
                }
                promises.push(this._drawEffect(f.img, tint));
            }

            // Next draw token effects
            for (const f of tokenEffects) promises.push(this._drawEffect(f, null));
            await Promise.all(promises);
        }

        // Draw the current stance in its own enlarged position (see `_refreshEffects` for placement).
        const stance = this.actor?.system?.stance;
        if (stance?.img) {
            this.effects.stance = await this._drawEffect(stance.img, Color.from(stance.tint ?? null));
        }

        // Draw overlay effect
        this.effects.overlay = await this._drawOverlay(overlay.src, overlay.tint);
        this.effects.bg.visible = true;
        this.effects.visible = wasVisible;
        this._refreshEffects();
    }

    /**
     * Refresh the display of status effects. Extends the core grid/overlay layout by positioning the
     * dedicated stance icon in an enlarged, lower position with its own rounded backdrop.
     *
     * @override
     */
    _refreshEffects() {
        // Keep the stance out of the core grid layout while the base positions status effects/overlay.
        const stance = this.effects?.stance ?? null;
        if (stance) this.effects.removeChild(stance);

        super._refreshEffects();

        // Enlarge the overlay effect beyond core's fixed 60% of the token size. Core already centered and
        // anchored it in `super._refreshEffects`, so only the dimensions need to change here.
        const overlayEffect = this.effects?.overlay;
        if (overlayEffect) {
            const { width, height } = this.document.getSize();
            overlayEffect.width = overlayEffect.height = Math.min(width, height) * OVERLAY_DISPLAY_SIZE;
        }

        if (!stance) return;

        const s = canvas.dimensions.uiScale;
        const { width, height } = this.document.getSize();
        const size = Math.min(width, height) * STANCE_DISPLAY.size;
        const half = size / 2;
        // Anchor to the bottom-right corner, inset by the configured margin.
        const cx = width - half - width * STANCE_DISPLAY.margin;
        const cy = height - half - height * STANCE_DISPLAY.margin;

        // Dark rounded backdrop, consistent with core status-effect styling (fill/line set by super).
        this.effects.bg.drawRoundedRect(cx - half + s, cy - half + s, size - 2 * s, size - 2 * s, 4 * s);

        // Re-add the stance above the status grid and position the enlarged icon.
        this.effects.addChild(stance);
        stance.anchor.set(0.5, 0.5);
        stance.width = stance.height = size;
        stance.position.set(cx, cy);

        // Keep the overlay (e.g. the "done" check mark) drawn on top of the stance.
        const overlay = this.effects.overlay;
        if (overlay && overlay !== stance) this.effects.addChild(overlay);
    }
}

export class ESCTokenRuler extends foundry.canvas.placeables.tokens.TokenRuler {
    /**
     * Get the maximum drag movement cost allowed for this token from actor speed.
     *
     * @returns {number} - Finite nonnegative max cost, or Infinity if no limit applies.
     */
    _getSpeedMovementLimit() {
        const speed = Number(this.token?.actor?.system?.speed);
        if (!Number.isFinite(speed) || speed < 0) return Infinity;
        return speed;
    }

    /**
     * Color grid highlights past the actor's speed in bands.
     *
     * @override
     */
    _getGridHighlightStyle(waypoint, offset) {
        const style = super._getGridHighlightStyle(waypoint, offset);
        const speed = this._getSpeedMovementLimit();
        const cost = Number(waypoint?.measurement?.cost);

        // Leave unreachable / hidden spaces (alpha 0) to the base implementation.
        if (!Number.isFinite(speed) || !Number.isFinite(cost) || style.alpha === 0) return style;

        // Within speed reads green rather than inheriting the acting user's color; bands beyond speed
        // step to yellow (up to double speed) then orange.
        const color =
            cost <= speed
                ? SPEED_BAND_COLORS.green
                : cost <= speed * 2
                  ? SPEED_BAND_COLORS.yellow
                  : SPEED_BAND_COLORS.orange;
        return { ...style, color };
    }
}
