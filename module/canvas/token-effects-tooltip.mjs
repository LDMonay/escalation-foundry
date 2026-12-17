import { SYSTEM } from "../const.mjs";
import { effectTileData, orderEffectTiles } from "../effects.mjs";

const TEMPLATE = `${SYSTEM.TEMPLATE_PATH}/canvas/token-effects-tooltip.hbs`;

/** Gap kept between the hovered pawn and the panel, in screen pixels. */
const TOKEN_GAP_PX = 10;

/** Minimum distance kept between the panel and the edges of the viewport, in screen pixels. */
const VIEWPORT_MARGIN_PX = 8;

/**
 * A floating panel listing a hovered pawn's active effects, shown while Ctrl is held.
 *
 * The pawn's status icons say *that* something is on it but not what: this reads its effects out by name
 * for anyone who cannot open the sheet — and, since it costs nothing, for the pawn's owner too. The list
 * mirrors the unit sheet's effect bar (see {@link ESCTokenEffectsTooltip.#prepareEffects}).
 *
 * The panel is driven from the `hoverToken` hook: hovering arms it and Ctrl reveals it, in either order —
 * a Ctrl press mid-hover shows it, releasing Ctrl hides it again.
 */
export class ESCTokenEffectsTooltip {
    /**
     * The pawn currently under the cursor, or `null` when nothing is hovered.
     *
     * @type {ESCToken|null}
     */
    static #token = null;

    /**
     * The panel element, created on first use and reused (hidden, never removed) afterwards.
     *
     * @type {HTMLElement|null}
     */
    static #element = null;

    /**
     * Whether the panel is currently shown, or is rendering towards being shown.
     *
     * @type {boolean}
     */
    static #shown = false;

    /**
     * Id of the most recent render. Bumped on every show and on every hide so an earlier, still-pending
     * template render knows to discard itself rather than paint stale content.
     *
     * @type {number}
     */
    static #renderId = 0;

    /**
     * Whether the key and canvas listeners are currently attached (they are held only while a pawn is
     * hovered).
     *
     * @type {boolean}
     */
    static #bound = false;

    /**
     * The panel's measured size, taken once per show. Its content does not change while it is up, so the
     * placement never has to read layout back — it only writes.
     *
     * @type {{width: number, height: number}}
     */
    static #size = { width: 0, height: 0 };

    /* -------------------------------------------- */

    /**
     * Arm the panel for a newly hovered pawn, showing it right away if Ctrl is already down.
     *
     * @param {ESCToken} token - The pawn the cursor entered.
     */
    static hoverIn(token) {
        if (!token?.actor) return;
        this.#token = token;
        this.#bind();
        if (game.keyboard.isModifierActive("CONTROL")) this.#show();
    }

    /* -------------------------------------------- */

    /**
     * Disarm the panel when the cursor leaves a pawn. A hover-out reported for some other pawn is ignored:
     * the cursor has already moved on to the one being tracked.
     *
     * @param {ESCToken} [token] - The pawn the cursor left.
     */
    static hoverOut(token) {
        if (token && token !== this.#token) return;
        this.#token = null;
        this.#unbind();
        this.#hide();
    }

    /* -------------------------------------------- */

    /**
     * Ctrl going down reveals the panel, Ctrl coming up hides it. Bound to the window rather than to the
     * canvas so a press that never moves the cursor still registers. Auto-repeat is dropped outright: held
     * keys fire tens of times a second, and re-deciding the panel's state on each of those repeats it.
     *
     * @param {KeyboardEvent} event - The originating key event.
     */
    static #onKeyChange = (event) => {
        if (event.repeat) return;
        if (event.ctrlKey || event.metaKey) this.#show();
        else this.#hide();
    };

    /**
     * Losing window focus (Alt-Tab, for instance) swallows the Ctrl key-up, which would otherwise leave the
     * panel pinned open until the cursor moved off the pawn.
     */
    static #onBlur = () => this.#hide();

    /**
     * Panning or zooming moves the pawn under the cursor, so the panel follows it rather than being torn
     * down and rebuilt.
     */
    static #onCanvasPan = () => {
        if (this.#shown) this.#position();
    };

    /** Changing scenes destroys the hovered pawn; nothing is left to describe. */
    static #onTearDown = () => this.hoverOut();

    /* -------------------------------------------- */

    /**
     * Render and reveal the panel for the hovered pawn. A pawn with no listed effects shows nothing at all
     * rather than an empty box.
     *
     * @returns {Promise<void>}
     */
    static async #show() {
        if (this.#shown) return;
        const token = this.#token;
        if (!token?.actor) return;
        const effects = this.#prepareEffects(token);
        if (!effects.length) return;

        this.#shown = true;
        const renderId = ++this.#renderId;
        const html = await foundry.applications.handlebars.renderTemplate(TEMPLATE, { effects });
        // The cursor may have left the pawn, or Ctrl been released, while the template rendered.
        if (renderId !== this.#renderId) return;

        const element = this.#getElement();
        element.innerHTML = html;
        // Measure and place while the panel is still hidden, so it cannot flash for a frame at its previous
        // position. This is the only layout read: the size is fixed for as long as the panel stays up.
        const { width, height } = element.getBoundingClientRect();
        this.#size = { width, height };
        this.#position();
        element.classList.add("active");
    }

    /* -------------------------------------------- */

    /** Hide the panel and invalidate any render still in flight. */
    static #hide() {
        this.#shown = false;
        this.#renderId++;
        this.#element?.classList.remove("active");
    }

    /* -------------------------------------------- */

    /**
     * The panel element, created on first use. It is appended to the body (not to the canvas, which is a
     * PIXI surface) and is inert: it reports state and must never intercept a click meant for the pawn.
     *
     * @returns {HTMLElement}
     */
    static #getElement() {
        if (this.#element?.isConnected) return this.#element;
        const element = document.createElement("aside");
        element.id = "esc-token-effects-tooltip";
        element.className = "escalation token-effects-tooltip themed theme-dark";
        document.body.appendChild(element);
        this.#element = element;
        return element;
    }

    /* -------------------------------------------- */

    /**
     * Place the panel beside the hovered pawn: to its right as sketched, flipping to its left when the
     * viewport has no room there, and vertically centered on the pawn.
     *
     * The pawn's canvas rectangle is converted to viewport coordinates through `stage.toGlobal` rather
     * than `canvas.clientCoordinatesFromCanvas`, which reads `stage.worldTransform` as-is: `Canvas#pan`
     * fires `canvasPan` right after setting the stage's pivot and scale but before PIXI recomputes that
     * transform, so the helper would report the pre-pan position. `toGlobal` recomputes the transform
     * chain on the spot — the same thing core relies on for its own HUD alignment inside `pan`.
     */
    static #position() {
        const token = this.#token;
        const element = this.#element;
        if (!token || !element) return;

        const bounds = token.bounds;
        const topLeft = canvas.stage.toGlobal({ x: bounds.left, y: bounds.top });
        const bottomRight = canvas.stage.toGlobal({ x: bounds.right, y: bounds.bottom });
        const { width, height } = this.#size;
        const maxX = Math.max(window.innerWidth - width - VIEWPORT_MARGIN_PX, VIEWPORT_MARGIN_PX);
        const maxY = Math.max(window.innerHeight - height - VIEWPORT_MARGIN_PX, VIEWPORT_MARGIN_PX);

        let x = bottomRight.x + TOKEN_GAP_PX;
        if (x > maxX) x = topLeft.x - TOKEN_GAP_PX - width;
        const y = (topLeft.y + bottomRight.y) / 2 - height / 2;

        element.style.left = `${Math.clamp(x, VIEWPORT_MARGIN_PX, maxX)}px`;
        element.style.top = `${Math.clamp(y, VIEWPORT_MARGIN_PX, maxY)}px`;
    }

    /* -------------------------------------------- */

    /**
     * Collect the pawn's effects in display order (Token effects, then Standard, then the active Stance),
     * mirroring the unit sheet's effect bar.
     *
     * The bar's set is the right one to mirror rather than the narrower set the pawn draws icons for: an
     * effect only earns an icon when it is temporary, which would drop permanent Token stacks and Standard
     * effects — exactly the ones a player cannot otherwise find out about. Effects a GM has explicitly
     * marked as never showing an icon stay out, and only the *active* stance is listed, since the others
     * are suppressed and apply nothing.
     *
     * @param {ESCToken} token - The hovered pawn.
     * @returns {object[]} Render data, one entry per listed effect.
     */
    static #prepareEffects(token) {
        const actor = token.actor;
        if (!actor) return [];

        const stance = actor.system?.stance ?? null;
        const listed = actor.effects.filter((e) => e !== stance && e.showIcon !== CONST.ACTIVE_EFFECT_SHOW_ICON.NEVER);
        // Stances are ordered last by `orderEffectTiles`, but only the active one is listed at all, so it is
        // filtered out above and appended here rather than coming through the ordering.
        const ordered = orderEffectTiles(listed);
        if (stance) ordered.push(stance);
        return ordered.map(effectTileData);
    }

    /* -------------------------------------------- */

    /** Listen for the modifier and for canvas movement, for as long as a pawn is hovered. */
    static #bind() {
        if (this.#bound) return;
        this.#bound = true;
        window.addEventListener("keydown", this.#onKeyChange);
        window.addEventListener("keyup", this.#onKeyChange);
        window.addEventListener("blur", this.#onBlur);
        Hooks.on("canvasPan", this.#onCanvasPan);
        Hooks.on("canvasTearDown", this.#onTearDown);
    }

    /** Release everything bound by {@link ESCTokenEffectsTooltip.#bind}. */
    static #unbind() {
        if (!this.#bound) return;
        this.#bound = false;
        window.removeEventListener("keydown", this.#onKeyChange);
        window.removeEventListener("keyup", this.#onKeyChange);
        window.removeEventListener("blur", this.#onBlur);
        Hooks.off("canvasPan", this.#onCanvasPan);
        Hooks.off("canvasTearDown", this.#onTearDown);
    }
}
