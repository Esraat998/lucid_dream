import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { PhoneServer } from "tanvir-engine/vite";


// `vite build --mode single` inlines everything into one shareable HTML file (dist-single/).
export default defineConfig(({ mode }) => ({
    base : './',

    resolve :
    {
        // One Pixi instance: tanvir-engine is linked, so without this Pixi could resolve twice.
        dedupe : ['pixi.js'],
    },

    server : PhoneServer({ https : mode === 'phone' }),

    plugins : mode === 'single' ? [viteSingleFile()] : [],

    build :
    {
        outDir : mode === 'single' ? 'dist-single' : 'dist',
        // Audio and fonts stay as files (never inlined as base64) except in the single-file build.
        assetsInlineLimit : mode === 'single' ? 100_000_000 : 4096,
        rollupOptions :
        {
            output : mode === 'single' ? {} : { manualChunks : { pixi : ['pixi.js'] } },
            // pixi-stats is dev-only but CommonJS; marking it side-effect-free keeps it out of production.
            treeshake :
            {
                moduleSideEffects(id : string) : boolean
                {
                    return !id.includes('pixi-stats');
                },
            },
        },
        chunkSizeWarningLimit : 1000,
    },
}));
