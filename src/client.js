/**
 * Aquarium client factory (authored source).
 *
 * `node build.mjs` concatenates this file AFTER vendor/aquarium-engine.js and
 * writes the standalone `client.js` that the Harness Web module loader serves.
 * The engine chunk defines `createAquarium` and its internals at module scope,
 * so this factory only wires it into the shell overlay slot.
 */
window.__ModuleLoader__.load({
  id: 'dsh-aquarium',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** Overlay entry id inside `shell.overlay`. */
    const ENTRY_ID = 'dsh-aquarium';

    /** Tunables of the ambient layer. Keep it quiet: artwork, not chrome. */
    const LOOK = {
      opacity: 1,
      density: 0.9,
    };

    /**
     * Monochrome ink: the layer draws with the host's own PRIMARY label
     * colour (declared on the canvas in CSS below), so light/dark themes get a
     * deeper neutral grey exactly like body text -?no aquarium tinting.
     */
    function currentInk(canvas) {
      const value = window.getComputedStyle(canvas).color;
      return value && value !== 'rgba(0, 0, 0, 0)' ? value : 'rgb(110, 118, 130)';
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

    function AquariumLayer(props) {
      const canvasRef = React.useRef(null);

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
            opacity: LOOK.opacity,
            density: LOOK.density,
            reducedMotion: reducedQuery.matches,
          });

          let disposed = false;

          // Re-read the computed ink when the host theme flips.
          const refreshTone = () => {
            if (disposed) return;
            try {
              api.setColor(currentInk(canvas));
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
          'aria-hidden': true,
          'data-dsh-aquarium': true,
          style: {
            position: 'fixed',
            inset: 0,
            overflow: 'hidden',
            pointerEvents: 'none',
            userSelect: 'none',
            zIndex: 0,
          },
        },
        h('canvas', {
          ref: canvasRef,
          style: {
            display: 'block',
            width: '100%',
            height: '100%',
            opacity: '1',
            color: 'var(--dsw-alias-label-primary)',
          },
        }),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.effect(
          () =>
            ctx.slots.inject('shell.overlay', () =>
              ctx.slots.register(
                { name: 'shell.overlay', id: ENTRY_ID, order: -50 },
                (props) => h(AquariumLayer, { ...props, ctx }),
              ),
            ),
          'dsh-aquarium: overlay layer',
        );
      },
    };
  },
});
