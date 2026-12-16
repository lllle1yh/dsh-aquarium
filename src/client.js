/**
 * Aquarium client factory (authored source).
 *
 * `node build.mjs` concatenates this file AFTER vendor/aquarium-engine.js and
 * writes the standalone `client.js` that the Harness Web module loader serves.
 *
 * Mounting: the layer registers in `conversation.hero.frame` (an HOC slot that
 * wraps the conversation body) instead of `shell.overlay`. The canvas is placed
 * BEHIND the conversation content (z-index -1 inside an isolated wrapper), so
 * messages, code and controls always paint on top and the fish only show in
 * the blank parts of the conversation area. This is the same seat the built-in
 * home whale uses.
 */
window.__ModuleLoader__.load({
  id: 'dsh-aquarium',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** Overlay entry id inside `conversation.hero.frame`. */
    const ENTRY_ID = 'dsh-aquarium';

    /** Tunables of the ambient layer. Keep it quiet: artwork, not chrome. */
    const LOOK = {
      opacity: 1,
      density: 0.9,
    };

    /** Canvas opacity: full on the blank hero, softer behind an active chat. */
    const HERO_OPACITY = '1';
    const CHAT_OPACITY = '0.62';

    /**
     * Sharks draw with the host's primary label colour (deep neutral ink);
     * fish keep the lighter secondary label colour so the small `-` dashes
     * stay soft and do not get darkened with the sharks. Both are resolved
     * from CSS variables declared on this layer's own DOM nodes, so light/dark
     * theme flips are followed automatically; there is no aquarium tint.
     */
    function currentInk(canvas) {
      const value = window.getComputedStyle(canvas).color;
      return value && value !== 'rgba(0, 0, 0, 0)' ? value : 'rgb(110, 118, 130)';
    }

    function currentFishInk(probe) {
      if (!probe) return 'rgb(150, 158, 170)';
      const value = window.getComputedStyle(probe).color;
      return value && value !== 'rgba(0, 0, 0, 0)' ? value : 'rgb(150, 158, 170)';
    }

    /** Subscribe to the host theme so the ink never keeps a stale tone. */
    function subscribeTheme(ctx, listener) {
      const disposers = [];
      try {
        disposers.push(ctx.on('theme/change', listener));
      } catch {
        // no theme event in this Host build; the observer below still covers it.
      }
      if (typeof MutationObserver === 'function' && document.body) {
        const observer = new MutationObserver(listener);
        observer.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'style'] });
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'data-ds-theme-source', 'style'] });
        disposers.push(() => observer.disconnect());
      }
      return () => {
        for (const dispose of disposers) {
          try {
            dispose();
          } catch {
            /* ignore teardown races */
          }
        }
      };
    }

    function AquariumFrame(props) {
      const canvasRef = React.useRef(null);
      const fishProbeRef = React.useRef(null);

      React.useEffect(() => {
        const canvas = canvasRef.current;
        if (canvas === null) return undefined;

        let cleanup = () => {};
        // Never let ambient art break the shell: a mount failure leaves the
        // layer empty instead of throwing through the slot render.
        try {
          const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
          const api = createAquarium(canvas, {
            color: currentInk(canvas),
            fishColor: currentFishInk(fishProbeRef.current),
            opacity: LOOK.opacity,
            density: LOOK.density,
            reducedMotion: reducedQuery.matches,
          });

          let disposed = false;

          // Re-read the computed inks when the host theme flips.
          const refreshTone = () => {
            if (disposed) return;
            try {
              api.setColor(currentInk(canvas), currentFishInk(fishProbeRef.current));
            } catch {
              /* tint failure must not stop the animation */
            }
          };
          const offTheme = subscribeTheme(props.ctx, refreshTone);

          const onMotionPreference = () => {
            if (reducedQuery.matches) api.pause();
            else api.resume();
          };
          reducedQuery.addEventListener('change', onMotionPreference);

          const onVisibility = () => {
            if (document.hidden) api.pause();
            else if (!reducedQuery.matches) api.resume();
          };
          document.addEventListener('visibilitychange', onVisibility);

          cleanup = () => {
            disposed = true;
            document.removeEventListener('visibilitychange', onVisibility);
            reducedQuery.removeEventListener('change', onMotionPreference);
            offTheme();
            api.destroy();
          };
        } catch (error) {
          if (window.console && typeof window.console.warn === 'function') {
            window.console.warn('[dsh-aquarium] layer unavailable:', error);
          }
        }

        return cleanup;
      }, []);

      return h(
        'div',
        {
          'data-dsh-aquarium': true,
          style: {
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            flex: '1 1 0',
            minWidth: 0,
            minHeight: 0,
            isolation: 'isolate',
          },
        },
        // Behind the conversation content: the wrapper is its own stacking
        // context, so z-index -1 paints above the page background but below
        // messages, code, the composer and every control.
        h('canvas', {
          ref: canvasRef,
          'aria-hidden': true,
          style: {
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            zIndex: -1,
            pointerEvents: 'none',
            display: 'block',
            opacity: props.hero ? HERO_OPACITY : CHAT_OPACITY,
            color: 'var(--dsw-alias-label-primary)',
          },
        }),
        // Invisible probe inside our own wrapper: the browser resolves the
        // secondary-label CSS variable to a concrete rgb() we can read.
        h('span', {
          ref: fishProbeRef,
          style: {
            position: 'absolute',
            width: 0,
            height: 0,
            overflow: 'hidden',
            visibility: 'hidden',
            color: 'var(--dsw-alias-label-secondary)',
          },
        }),
        props.children,
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.effect(
          () =>
            ctx.slots.inject('conversation.hero.frame', () =>
              ctx.slots.register(
                { name: 'conversation.hero.frame', id: ENTRY_ID },
                (props) => h(AquariumFrame, { ...props, ctx }),
              ),
            ),
          'dsh-aquarium: conversation frame layer',
        );
      },
    };
  },
});
